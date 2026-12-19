import { NextResponse } from 'next/server'
import {
  getVerbrauchMedium,
  updateVerbrauchMedium,
  deleteVerbrauchMedium,
} from '@/lib/db/verbrauch'
import { requireWriteWartung, requireReadWartung } from '@/lib/api-auth'
import { legacyNull, withAuth, zText, zWeight } from '@/lib/api-handler'
import { z } from 'zod'
import { zVerbrauchMessmodus } from '@/lib/api-schemas'

const updateSchema = z.object({
  name: zText(100).nullish().transform(legacyNull),
  einheit: zText(50).nullish().transform(legacyNull),
  messmodus: zVerbrauchMessmodus.nullish().transform(legacyNull),
  label_wert_start: zText(100).nullish().transform(legacyNull),
  label_wert_ende: zText(100).nullish().transform(legacyNull),
  dichte_kg_pro_l: z.number().min(0).max(100).nullish(),
  leergewicht_kg: zWeight.nullish(),
  sort_order: z.number().int().nullish().transform(legacyNull),
  ist_aktiv: z.boolean().nullish().transform(legacyNull),
})

export const GET = withAuth<{ id: string }>(
  async ({ db, params, tenant }) => {
    const item = await getVerbrauchMedium(db, tenant.id, params.id)
    if (!item) {
      return NextResponse.json({ error: 'Nicht gefunden' }, { status: 404 })
    }
    return NextResponse.json({ success: true, data: item })
  },
  { modul: 'verbrauch', route: 'GET /api/verbrauch-medien/[id]', permission: requireReadWartung }
)

export const PUT = withAuth<{ id: string }, typeof updateSchema>(
  async ({ db, body, params, tenant }) => {
    const item = await updateVerbrauchMedium(db, tenant.id, params.id, body)
    if (!item) {
      return NextResponse.json({ error: 'Nicht gefunden' }, { status: 404 })
    }
    return NextResponse.json({ success: true, data: item })
  },
  { modul: 'verbrauch', route: 'PUT /api/verbrauch-medien/[id]', schema: updateSchema, permission: requireWriteWartung }
)

export const DELETE = withAuth<{ id: string }>(
  async ({ db, params, tenant }) => {
    const ok = await deleteVerbrauchMedium(db, tenant.id, params.id)
    if (!ok) {
      return NextResponse.json({ error: 'Nicht gefunden' }, { status: 404 })
    }
    return NextResponse.json({ success: true })
  },
  { modul: 'verbrauch', route: 'DELETE /api/verbrauch-medien/[id]', permission: requireWriteWartung }
)
