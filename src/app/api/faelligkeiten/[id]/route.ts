import { NextResponse } from 'next/server'
import { getFaelligkeit, updateFaelligkeit, deleteFaelligkeit } from '@/lib/db/wartung'
import { requireWriteWartung, requireReadWartung } from '@/lib/api-auth'
import { legacyNull, withAuth, zOptId, zText } from '@/lib/api-handler'
import { z } from 'zod'
import { zFaelligkeitKategorie, zFaelligkeitTyp, zIntervallEinheit, zIntervallRhythmus, zIntervallWert, zNullableDate, zWarnungTage } from '@/lib/api-schemas'

const updateSchema = z.object({
  name: zText(200).nullish().transform(legacyNull),
  kategorie: zFaelligkeitKategorie.nullish().transform(legacyNull),
  typ: zFaelligkeitTyp.nullish().transform(legacyNull),
  equipment_id: zOptId.nullish(),
  transport_id: zOptId.nullish(),
  bezug_datum: zNullableDate,
  gueltig_bis: zNullableDate,
  letzte_erledigung_am: zNullableDate,
  intervall_einheit: zIntervallEinheit.nullish(),
  intervall_wert: zIntervallWert.nullish(),
  intervall_rhythmus: zIntervallRhythmus.nullish(),
  warnung_tage_vorher: zWarnungTage.nullish().transform(legacyNull),
  sicherheitsrelevant: z.boolean().nullish().transform(legacyNull),
  quittierung_erforderlich: z.boolean().nullish().transform(legacyNull),
  notizen: zText(5000).nullish(),
  is_archived: z.boolean().nullish().transform(legacyNull),
})

export const GET = withAuth<{ id: string }>(
  async ({ db, params, tenant }) => {
    const item = await getFaelligkeit(db, tenant.id, params.id)
    if (!item) {
      return NextResponse.json({ error: 'Nicht gefunden' }, { status: 404 })
    }
    return NextResponse.json({ success: true, data: item })
  },
  { modul: 'wartung', route: 'GET /api/faelligkeiten/[id]', permission: requireReadWartung }
)

export const PUT = withAuth<{ id: string }, typeof updateSchema>(
  async ({ db, body, params, tenant }) => {
    const item = await updateFaelligkeit(db, tenant.id, params.id, body)
    if (!item) {
      return NextResponse.json({ error: 'Nicht gefunden oder Update fehlgeschlagen' }, { status: 404 })
    }
    return NextResponse.json({ success: true, data: item })
  },
  { modul: 'wartung', route: 'PUT /api/faelligkeiten/[id]', schema: updateSchema, permission: requireWriteWartung }
)

export const DELETE = withAuth<{ id: string }>(
  async ({ db, params, tenant }) => {
    const ok = await deleteFaelligkeit(db, tenant.id, params.id)
    if (!ok) {
      return NextResponse.json({ error: 'Nicht gefunden' }, { status: 404 })
    }
    return NextResponse.json({ success: true })
  },
  { modul: 'wartung', route: 'DELETE /api/faelligkeiten/[id]', permission: requireWriteWartung }
)
