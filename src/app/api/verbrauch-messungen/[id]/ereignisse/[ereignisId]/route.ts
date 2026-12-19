import { NextResponse } from 'next/server'
import { updateVerbrauchEreignis, deleteVerbrauchEreignis } from '@/lib/db/verbrauch'
import { requireWriteWartung } from '@/lib/api-auth'
import { legacyNull, withAuth, zText } from '@/lib/api-handler'
import { z } from 'zod'
import { zNullableDate } from '@/lib/api-schemas'

type Params = { id: string; ereignisId: string }

const ereignisSchema = z.object({
  menge: z.number().min(-1_000_000).max(1_000_000).nullish().transform(legacyNull),
  datum: zNullableDate,
  notizen: zText(5000).nullish(),
})

export const PUT = withAuth<Params, typeof ereignisSchema>(
  async ({ db, body, params, tenant }) => {
    // Zugehörigkeit vor dem Schreiben prüfen – fremde Messung ändert nichts
    const result = await updateVerbrauchEreignis(db, tenant.id, params.ereignisId, body, params.id)
    if (!result) {
      return NextResponse.json({ error: 'Nicht gefunden' }, { status: 404 })
    }
    return NextResponse.json({
      success: true,
      data: { ereignis: result.ereignis, messung: result.messung },
    })
  },
  {
    modul: 'verbrauch',
    route: 'PUT /api/verbrauch-messungen/[id]/ereignisse/[ereignisId]',
    schema: ereignisSchema,
    permission: requireWriteWartung,
  }
)

export const DELETE = withAuth<Params>(
  async ({ db, params, tenant }) => {
    const result = await deleteVerbrauchEreignis(db, tenant.id, params.ereignisId, params.id)
    if (!result.ok) {
      return NextResponse.json({ error: 'Nicht gefunden' }, { status: 404 })
    }
    return NextResponse.json({ success: true, data: { messung: result.messung } })
  },
  { modul: 'verbrauch', route: 'DELETE /api/verbrauch-messungen/[id]/ereignisse/[ereignisId]', permission: requireWriteWartung }
)
