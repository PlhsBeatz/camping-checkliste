import { NextResponse } from 'next/server'
import type { R2Bucket } from '@cloudflare/workers-types'
import { getCampingPhotosR2, getTeamR2 } from '@/lib/db/client'
import { getTransportVehicleById } from '@/lib/db/transport'
import {
  clearTransportGrundrissImage,
  getWohnwagenKatalogById,
  setKatalogGrundrissImageFallsLeer,
  setTransportGrundrissImage,
} from '@/lib/wohnwagen-katalog-db'
import { buildWohnwagenKatalogImageKey, fetchAndProcessFloorplan } from '@/lib/wohnwagen-katalog-research'
import { processGrundrissImage } from '@/lib/grundriss-image-process'
import { loescheTeamGrundrisse, teamGrundrissKey } from '@/lib/grundriss-team'
import { ApiError, legacyNull, withAuth, zOptId, zText, apiErrorResponse } from '@/lib/api-handler'
import { z } from 'zod'
import { grundrissSchluesselZulaessig, KATALOG_R2_PRAEFIX, type TeamBucket } from '@/lib/r2-team'

const applySchema = z.object({
  katalogId: zOptId.nullish().transform(legacyNull),
  applyToTransportId: zOptId.nullish(),
  mode: z.enum(['url', 'keep', 'reprocess-existing', 'skip', 'clear']).nullish().transform(legacyNull),
  imageUrl: zText(2000).nullish(),
})

/** Katalog-Bilder ersetzt oder löscht kein Team – das Fahrzeug bekommt eine eigene Kopie */
const KATALOG_NUR_ERGAENZEN = 'Das Katalog-Bild bleibt unverändert. Zum Ändern zuerst das Fahrzeug speichern.'

function imageResponseUrl(opts: { katalogId: string; transportId: string | null }): string {
  const t = Date.now()
  if (opts.transportId) {
    return `/api/transport-vehicles/${encodeURIComponent(opts.transportId)}/grundriss-image?t=${t}`
  }
  return `/api/transport-vehicles/katalog/${encodeURIComponent(opts.katalogId)}/image?t=${t}`
}

interface Bild {
  data: Uint8Array | ArrayBuffer
  contentType: string
  sourceUrl: string | null
}

/**
 * Bild speichern (Sicherheitsreview #417):
 * - Fahrzeug angegeben → Kopie unter `m/<team>/grundriss/<fahrzeug>/…`, ältere Kopien weg
 * - Katalog → nur ergänzen, solange er für das Modell noch kein Bild hat
 * `false`, wenn nichts gespeichert wurde (kein Fahrzeug und der Katalog hat schon ein Bild).
 */
async function speichereBild(opts: {
  db: D1Database
  bucket: R2Bucket
  teamBucket: TeamBucket
  mandantId: string
  katalogId: string
  katalogHatBild: boolean
  transportId: string | null
  bild: Bild
}): Promise<boolean> {
  const { db, bucket, bild } = opts
  let gespeichert = false
  if (opts.transportId) {
    const key = teamGrundrissKey(opts.mandantId, opts.transportId, bild.contentType)
    await opts.teamBucket.put(key, bild.data, { httpMetadata: { contentType: bild.contentType } })
    const ok = await setTransportGrundrissImage(db, opts.mandantId, opts.transportId, {
      r2Key: key,
      contentType: bild.contentType,
    })
    if (!ok) {
      await opts.teamBucket.delete(key)
      throw new ApiError(404, 'not_found', 'Fahrzeug nicht gefunden')
    }
    await loescheTeamGrundrisse(bucket, opts.mandantId, opts.transportId, key)
    gespeichert = true
  }
  if (!opts.katalogHatBild) {
    const key = buildWohnwagenKatalogImageKey(opts.katalogId, bild.contentType)
    await bucket.put(key, bild.data, { httpMetadata: { contentType: bild.contentType } })
    // Gleichzeitig hat ein anderes Team ergänzt → unsere Datei wieder weg, der Katalog bleibt
    if (await setKatalogGrundrissImageFallsLeer(db, opts.katalogId, { ...bild, r2Key: key })) gespeichert = true
    else await bucket.delete(key)
  }
  return gespeichert
}

/**
 * POST /api/transport-vehicles/katalog-apply-image
 * User-gewähltes Bild verarbeiten und speichern (überschreibt vorhandenes).
 */
export const POST = withAuth(
  async ({ db, env, body, tenant }) => {
    const katalogId = typeof body.katalogId === 'string' ? body.katalogId.trim() : ''
    if (!katalogId) {
      return apiErrorResponse(400, 'validation', 'katalogId erforderlich')
    }
    const mode = body.mode ?? 'url'
    const transportId = body.applyToTransportId?.trim() || null

    const bucket = await getCampingPhotosR2(env)
    const team = await getTeamR2(env, tenant.id)
    if (!bucket || !team) {
      return apiErrorResponse(503, 'not_configured', 'R2 nicht verfügbar')
    }

    const entry = await getWohnwagenKatalogById(db, katalogId)
    if (!entry) {
      return apiErrorResponse(404, 'not_found', 'Katalogeintrag nicht gefunden')
    }
    // Fahrzeug nur aus dem eigenen Team; fremde wie unbekannte
    const vehicle = transportId ? await getTransportVehicleById(db, tenant.id, transportId) : null
    if (transportId && !vehicle) {
      return apiErrorResponse(404, 'not_found', 'Fahrzeug nicht gefunden')
    }
    const katalogKey =
      entry.r2_object_key && entry.r2_object_key.startsWith(KATALOG_R2_PRAEFIX) ? entry.r2_object_key : null
    const fahrzeugKey =
      vehicle?.grundriss_bild_r2_key && grundrissSchluesselZulaessig(vehicle.grundriss_bild_r2_key, tenant.id)
        ? vehicle.grundriss_bild_r2_key
        : null
    const antwort = (data: { imageUrl: string | null; warning: string | null; kept: boolean; skipped: boolean; cleared: boolean }) =>
      NextResponse.json({ success: true, data })
    const ziel = { db, bucket, teamBucket: team, mandantId: tenant.id, katalogId, katalogHatBild: !!katalogKey, transportId }

    if (mode === 'skip') {
      return antwort({ imageUrl: null, warning: null, kept: true, skipped: true, cleared: false })
    }

    if (mode === 'clear') {
      // Nur das Bild des Fahrzeugs (samt Kopien im Team) – nie das Katalog-Bild
      if (!transportId) throw new ApiError(409, 'conflict', KATALOG_NUR_ERGAENZEN)
      await clearTransportGrundrissImage(db, tenant.id, transportId)
      await loescheTeamGrundrisse(bucket, tenant.id, transportId)
      return antwort({ imageUrl: null, warning: 'Gespeichertes Grundriss-Bild entfernt.', kept: false, skipped: false, cleared: true })
    }

    if (mode === 'keep') {
      if (transportId && katalogKey && !fahrzeugKey) {
        // Fahrzeug ohne eigenes Bild: Katalog-Bild als Kopie ins Team übernehmen
        const obj = await bucket.get(katalogKey)
        if (!obj) return apiErrorResponse(404, 'not_found', 'Bilddatei fehlt in R2')
        await speichereBild({
          ...ziel,
          bild: {
            data: await obj.arrayBuffer(),
            contentType: obj.httpMetadata?.contentType || entry.content_type || 'image/webp',
            sourceUrl: entry.grundriss_bild_url ?? null,
          },
        })
      } else if (!katalogKey && !fahrzeugKey) {
        return apiErrorResponse(400, 'validation', 'Kein bestehendes Bild zum Behalten')
      }
      return antwort({ imageUrl: imageResponseUrl({ katalogId, transportId }), warning: null, kept: true, skipped: false, cleared: false })
    }

    if (mode === 'reprocess-existing') {
      // Quelle: eigenes Fahrzeug-Bild, sonst das Katalog-Bild
      const quelle = fahrzeugKey ?? katalogKey
      if (!quelle) {
        return apiErrorResponse(400, 'validation', 'Kein bestehendes Bild zum Neuverarbeiten')
      }
      if (!transportId) throw new ApiError(409, 'conflict', KATALOG_NUR_ERGAENZEN)
      const obj = await bucket.get(quelle)
      if (!obj) {
        return apiErrorResponse(404, 'not_found', 'Bilddatei fehlt in R2')
      }
      const mime =
        obj.httpMetadata?.contentType ||
        (quelle === fahrzeugKey ? vehicle?.grundriss_bild_content_type : entry.content_type) ||
        'image/jpeg'
      const processed = await processGrundrissImage(new Uint8Array(await obj.arrayBuffer()), mime)
      if (!processed.ok) {
        return apiErrorResponse(422, 'unprocessable', `Neuverarbeitung fehlgeschlagen: ${processed.reason}`)
      }
      await speichereBild({
        ...ziel,
        bild: { data: processed.data, contentType: processed.mime, sourceUrl: entry.grundriss_bild_url ?? null },
      })
      return antwort({
        imageUrl: imageResponseUrl({ katalogId, transportId }),
        warning: processed.cropped ? 'Bestehendes Bild neu zugeschnitten.' : 'Bestehendes Bild neu gespeichert.',
        kept: false,
        skipped: false,
        cleared: false,
      })
    }

    // mode === 'url'
    const imageUrl = typeof body.imageUrl === 'string' ? body.imageUrl.trim() : ''
    if (!imageUrl) {
      return apiErrorResponse(400, 'validation', 'imageUrl erforderlich')
    }
    // Ohne Fahrzeug ginge das Bild nur in den Katalog – der hat aber schon eins
    if (!transportId && katalogKey) throw new ApiError(409, 'conflict', KATALOG_NUR_ERGAENZEN)

    let referer = entry.source_url
    if (!referer || /\.pdf(\?|$)/i.test(referer)) {
      try {
        referer = new URL(imageUrl).origin + '/'
      } catch {
        referer = 'https://caravanvergelijker.nl/'
      }
    }

    const geladen = await fetchAndProcessFloorplan({ imageUrl, referer })
    await speichereBild({ ...ziel, bild: geladen })

    return antwort({
      imageUrl: imageResponseUrl({ katalogId, transportId }),
      warning: geladen.warning,
      kept: false,
      skipped: false,
      cleared: false,
    })
  },
  { route: 'POST /api/transport-vehicles/katalog-apply-image', schema: applySchema, role: 'admin' }
)
