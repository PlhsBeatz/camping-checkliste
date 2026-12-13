import { NextResponse } from 'next/server'
import { getCampingPhotosR2 } from '@/lib/db/client'
import type { WohnwagenKatalogEntry } from '@/lib/db/types'
import {
  researchAndUpsertWohnwagenKatalog,
  type FloorplanCandidate,
} from '@/lib/wohnwagen-katalog-research'
import { legacyNull, withAuth, zOptId, zText } from '@/lib/api-handler'
import { z } from 'zod'

const refreshSchema = z.object({
  hersteller: zText(200).nullish().transform(legacyNull),
  modell: zText(200).nullish().transform(legacyNull),
  baujahr: z.number().int().min(1900).max(2100).nullish(),
  applyToTransportId: zOptId.nullish(),
})


export type KatalogRefreshResponse = {
  entry: WohnwagenKatalogEntry
  /** Vorhandenes Bild (noch nicht durch User-Wahl ersetzt) */
  imageUrl: string | null
  imageApplied: boolean
  imageWarning?: string | null
  sourceNotes?: string | null
  massKlarheit?: string | null
  /** Bis zu 8 Kandidaten zur manuellen Auswahl */
  imageCandidates: FloorplanCandidate[]
  existingImageUrl: string | null
  katalogId: string
}

/** POST /api/transport-vehicles/katalog-refresh – Netz-Recherche Maße + Bildkandidaten */
export const POST = withAuth(
  async ({ db, env, body, tenant }) => {
    const apiKey = env.OPENROUTER_API_KEY?.trim()
    if (!apiKey) {
      return NextResponse.json(
        { success: false, error: 'OPENROUTER_API_KEY ist nicht konfiguriert' },
        { status: 503 }
      )
    }

    const hersteller = typeof body.hersteller === 'string' ? body.hersteller.trim() : ''
    const modell = typeof body.modell === 'string' ? body.modell.trim() : ''
    if (!hersteller || !modell) {
      return NextResponse.json(
        { success: false, error: 'hersteller und modell sind erforderlich' },
        { status: 400 }
      )
    }

    const baujahr =
      body.baujahr != null && body.baujahr !== ('' as unknown as number)
        ? Number(body.baujahr)
        : null

    const bucket = await getCampingPhotosR2(env)

    const result = await researchAndUpsertWohnwagenKatalog({
      hersteller,
      modell,
      baujahr: baujahr != null && Number.isFinite(baujahr) ? baujahr : null,
      apiKey,
      db,
      bucket,
      mandantId: tenant.id,
      applyToTransportId: body.applyToTransportId?.trim() || null,
    })

    const existingImageUrl = result.existingImageUrl
    const data: KatalogRefreshResponse = {
      entry: result.entry,
      imageUrl: existingImageUrl,
      imageApplied: false,
      imageWarning: result.imageWarning,
      sourceNotes: result.sourceNotes,
      massKlarheit: result.massKlarheit,
      imageCandidates: result.imageCandidates,
      existingImageUrl,
      katalogId: result.entry.id,
    }

    return NextResponse.json({ success: true, data })
  },
  { route: 'POST /api/transport-vehicles/katalog-refresh', schema: refreshSchema, role: 'admin' }
)
