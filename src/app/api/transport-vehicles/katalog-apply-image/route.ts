import { NextResponse } from 'next/server'
import { getCampingPhotosR2 } from '@/lib/db/client'
import { getTransportVehicleById } from '@/lib/db/transport'
import {
  clearKatalogGrundrissImage,
  clearTransportGrundrissImage,
  getWohnwagenKatalogById,
  setKatalogGrundrissImage,
  setTransportGrundrissImage,
} from '@/lib/wohnwagen-katalog-db'
import {
  buildWohnwagenKatalogImageKey,
  deleteStaleKatalogImages,
  fetchProcessAndStoreFloorplan,
} from '@/lib/wohnwagen-katalog-research'
import { processGrundrissImage } from '@/lib/grundriss-image-process'
import { legacyNull, withAuth, zOptId, zText, apiErrorResponse } from '@/lib/api-handler'
import { z } from 'zod'
import { grundrissSchluesselZulaessig } from '@/lib/r2-team'

const applySchema = z.object({
  katalogId: zOptId.nullish().transform(legacyNull),
  applyToTransportId: zOptId.nullish(),
  mode: z.enum(['url', 'keep', 'reprocess-existing', 'skip', 'clear']).nullish().transform(legacyNull),
  imageUrl: zText(2000).nullish(),
})


function imageResponseUrl(opts: {
  katalogId: string
  transportId: string | null
}): string {
  const t = Date.now()
  if (opts.transportId) {
    return `/api/transport-vehicles/${encodeURIComponent(opts.transportId)}/grundriss-image?t=${t}`
  }
  return `/api/transport-vehicles/katalog/${encodeURIComponent(opts.katalogId)}/image?t=${t}`
}

async function persistImageKeys(opts: {
  db: D1Database
  mandantId: string
  katalogId: string
  transportId: string | null
  r2Key: string
  contentType: string
  sourceUrl?: string | null
}): Promise<void> {
  const katalogOk = await setKatalogGrundrissImage(opts.db, opts.katalogId, {
    r2Key: opts.r2Key,
    contentType: opts.contentType,
    sourceUrl: opts.sourceUrl ?? null,
  })
  if (!katalogOk) {
    throw new Error('Katalog-Bild konnte nicht gespeichert werden')
  }
  if (opts.transportId) {
    const transportOk = await setTransportGrundrissImage(opts.db, opts.mandantId, opts.transportId, {
      r2Key: opts.r2Key,
      contentType: opts.contentType,
    })
    if (!transportOk) {
      throw new Error(
        'Bild im Katalog gespeichert, aber Fahrzeug-Bild konnte nicht überschrieben werden'
      )
    }
  }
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
    if (!bucket) {
      return apiErrorResponse(503, 'not_configured', 'R2 nicht verfügbar')
    }

    const entry = await getWohnwagenKatalogById(db, katalogId)
    if (!entry) {
      return apiErrorResponse(404, 'not_found', 'Katalogeintrag nicht gefunden')
    }

    if (mode === 'skip') {
      return NextResponse.json({
        success: true,
        data: {
          imageUrl: null,
          warning: null as string | null,
          kept: true,
          skipped: true,
          cleared: false,
        },
      })
    }

    if (mode === 'clear') {
      await clearKatalogGrundrissImage(db, katalogId)
      if (transportId) {
        await clearTransportGrundrissImage(db, tenant.id, transportId)
      }
      try {
        const listed = await bucket.list({ prefix: `wwk/${katalogId}/` })
        for (const obj of listed.objects) {
          if (obj.key) await bucket.delete(obj.key)
        }
      } catch {
        /* orphan ok */
      }
      return NextResponse.json({
        success: true,
        data: {
          imageUrl: null,
          warning: 'Gespeichertes Grundriss-Bild entfernt.',
          kept: false,
          skipped: false,
          cleared: true,
        },
      })
    }

    if (mode === 'keep') {
      const r2Key = entry.r2_object_key
      const contentType = entry.content_type || 'image/webp'
      if (!r2Key && transportId) {
        const vehicle = await getTransportVehicleById(db, tenant.id, transportId)
        if (vehicle?.grundriss_bild_r2_key) {
          return NextResponse.json({
            success: true,
            data: {
              imageUrl: imageResponseUrl({ katalogId, transportId }),
              warning: null as string | null,
              kept: true,
              skipped: false,
              cleared: false,
            },
          })
        }
      }
      if (!r2Key) {
        return apiErrorResponse(400, 'validation', 'Kein bestehendes Bild zum Behalten')
      }
      if (transportId) {
        const ok = await setTransportGrundrissImage(db, tenant.id, transportId, { r2Key, contentType })
        if (!ok) {
          return apiErrorResponse(500, 'internal', 'Fahrzeug-Bild konnte nicht aktualisiert werden')
        }
      }
      return NextResponse.json({
        success: true,
        data: {
          imageUrl: imageResponseUrl({ katalogId, transportId }),
          warning: null as string | null,
          kept: true,
          skipped: false,
          cleared: false,
        },
      })
    }

    if (mode === 'reprocess-existing') {
      let sourceKey = entry.r2_object_key
      let sourceMime = entry.content_type || 'image/jpeg'
      if (!sourceKey && transportId) {
        const vehicle = await getTransportVehicleById(db, tenant.id, transportId)
        // Nur Katalog-Bilder oder Dateien des Teams in den gemeinsamen Katalog übernehmen
        if (vehicle?.grundriss_bild_r2_key && grundrissSchluesselZulaessig(vehicle.grundriss_bild_r2_key, tenant.id)) {
          sourceKey = vehicle.grundriss_bild_r2_key
          sourceMime = vehicle.grundriss_bild_content_type || sourceMime
        }
      }
      if (!sourceKey) {
        return apiErrorResponse(400, 'validation', 'Kein bestehendes Bild zum Neuverarbeiten')
      }
      const obj = await bucket.get(sourceKey)
      if (!obj) {
        return apiErrorResponse(404, 'not_found', 'Bilddatei fehlt in R2')
      }
      const bytes = new Uint8Array(await obj.arrayBuffer())
      const mime = obj.httpMetadata?.contentType || sourceMime
      const processed = await processGrundrissImage(bytes, mime)
      if (!processed.ok) {
        return apiErrorResponse(422, 'unprocessable', `Neuverarbeitung fehlgeschlagen: ${processed.reason}`)
      }
      const r2Key = buildWohnwagenKatalogImageKey(katalogId, processed.mime)
      await bucket.put(r2Key, processed.data, {
        httpMetadata: { contentType: processed.mime },
      })
      await deleteStaleKatalogImages(bucket, katalogId, r2Key)
      await persistImageKeys({
        db,
        mandantId: tenant.id,
        katalogId,
        transportId,
        r2Key,
        contentType: processed.mime,
        sourceUrl: entry.grundriss_bild_url,
      })
      return NextResponse.json({
        success: true,
        data: {
          imageUrl: imageResponseUrl({ katalogId, transportId }),
          warning: processed.cropped
            ? 'Bestehendes Bild neu zugeschnitten.'
            : 'Bestehendes Bild neu gespeichert.',
          kept: false,
          skipped: false,
          cleared: false,
        },
      })
    }

    // mode === 'url'
    const imageUrl = typeof body.imageUrl === 'string' ? body.imageUrl.trim() : ''
    if (!imageUrl) {
      return apiErrorResponse(400, 'validation', 'imageUrl erforderlich')
    }

    let referer = entry.source_url
    if (!referer || /\.pdf(\?|$)/i.test(referer)) {
      try {
        referer = new URL(imageUrl).origin + '/'
      } catch {
        referer = 'https://caravanvergelijker.nl/'
      }
    }

    const stored = await fetchProcessAndStoreFloorplan({
      imageUrl,
      katalogId,
      bucket,
      referer,
    })
    await persistImageKeys({
      db,
      mandantId: tenant.id,
      katalogId,
      transportId,
      r2Key: stored.r2Key,
      contentType: stored.contentType,
      sourceUrl: stored.sourceUrl,
    })

    return NextResponse.json({
      success: true,
      data: {
        imageUrl: imageResponseUrl({ katalogId, transportId }),
        warning: stored.warning,
        kept: false,
        skipped: false,
        cleared: false,
      },
    })
  },
  { route: 'POST /api/transport-vehicles/katalog-apply-image', schema: applySchema, role: 'admin' }
)
