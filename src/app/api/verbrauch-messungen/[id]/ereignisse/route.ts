import { NextResponse } from 'next/server'
import { getVerbrauchMessung, createVerbrauchEreignis } from '@/lib/db/verbrauch'
import { requireWriteWartung, requireReadWartung } from '@/lib/api-auth'
import { ApiError, legacyNull, withAuth, zText } from '@/lib/api-handler'
import { z } from 'zod'
import { zNullableDate } from '@/lib/api-schemas'

const ereignisSchema = z.object({
  menge: z.number().min(-1_000_000).max(1_000_000).nullish().transform(legacyNull),
  datum: zNullableDate,
  notizen: zText(5000).nullish(),
})

export const GET = withAuth<{ id: string }>(
  async ({ db, params, tenant }) => {
    const messung = await getVerbrauchMessung(db, tenant.id, params.id)
    if (!messung) {
      return NextResponse.json({ error: 'Nicht gefunden' }, { status: 404 })
    }
    return NextResponse.json({ success: true, data: messung.ereignisse ?? [] })
  },
  { modul: 'verbrauch', route: 'GET /api/verbrauch-messungen/[id]/ereignisse', permission: requireReadWartung }
)

export const POST = withAuth<{ id: string }, typeof ereignisSchema>(
  async ({ db, body, params, tenant }) => {
    if (body.menge == null || !(Number(body.menge) > 0)) {
      return NextResponse.json({ error: 'menge muss > 0 sein' }, { status: 400 })
    }

    const result = await createVerbrauchEreignis(db, tenant.id, {
      messung_id: params.id,
      menge: Number(body.menge),
      datum: body.datum ?? null,
      notizen: body.notizen ?? null,
    })
    // Menge ist oben geprüft – null heißt: Messung unbekannt oder aus einem anderen Team (#416)
    if (!result) throw new ApiError(404, 'not_found', 'Messung nicht gefunden')
    return NextResponse.json({
      success: true,
      data: { ereignis: result.ereignis, messung: result.messung },
    })
  },
  {
    modul: 'verbrauch',
    route: 'POST /api/verbrauch-messungen/[id]/ereignisse',
    schema: ereignisSchema,
    permission: requireWriteWartung,
  }
)
