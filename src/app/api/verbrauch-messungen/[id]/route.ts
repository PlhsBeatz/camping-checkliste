import { NextResponse } from 'next/server'
import {
  getVerbrauchMessung,
  updateVerbrauchMessung,
  deleteVerbrauchMessung,
} from '@/lib/db/verbrauch'
import { requireWriteWartung, requireReadWartung } from '@/lib/api-auth'
import { legacyNull, withAuth, zOptId, zText } from '@/lib/api-handler'
import { z } from 'zod'
import { zNullableDate } from '@/lib/api-schemas'

const updateSchema = z.object({
  typ: zText(100).nullish().transform(legacyNull),
  urlaub_id: zOptId.nullish(),
  equipment_id: zOptId.nullish(),
  transport_id: zOptId.nullish(),
  messdatum_start: zNullableDate,
  messdatum_ende: zNullableDate,
  wert_start: z.number().min(-1_000_000).max(1_000_000).nullish(),
  wert_ende: z.number().min(-1_000_000).max(1_000_000).nullish(),
  einheit: zText(50).nullish().transform(legacyNull),
  notizen: zText(5000).nullish(),
})

export const GET = withAuth<{ id: string }>(
  async ({ db, params }) => {
    const item = await getVerbrauchMessung(db, params.id)
    if (!item) {
      return NextResponse.json({ error: 'Nicht gefunden' }, { status: 404 })
    }
    return NextResponse.json({ success: true, data: item })
  },
  { route: 'GET /api/verbrauch-messungen/[id]', permission: requireReadWartung }
)

export const PUT = withAuth<{ id: string }, typeof updateSchema>(
  async ({ db, body, params }) => {
    const item = await updateVerbrauchMessung(db, params.id, body)
    if (!item) {
      return NextResponse.json({ error: 'Nicht gefunden' }, { status: 404 })
    }
    return NextResponse.json({ success: true, data: item })
  },
  { route: 'PUT /api/verbrauch-messungen/[id]', schema: updateSchema, permission: requireWriteWartung }
)

export const DELETE = withAuth<{ id: string }>(
  async ({ db, params }) => {
    const ok = await deleteVerbrauchMessung(db, params.id)
    if (!ok) {
      return NextResponse.json({ error: 'Nicht gefunden' }, { status: 404 })
    }
    return NextResponse.json({ success: true })
  },
  { route: 'DELETE /api/verbrauch-messungen/[id]', permission: requireWriteWartung }
)
