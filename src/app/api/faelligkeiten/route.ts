import { NextResponse } from 'next/server'
import { getFaelligkeiten, createFaelligkeit, faelligkeitReferenzenImTeam } from '@/lib/db/wartung'
import { requireWriteWartung, requireReadWartung } from '@/lib/api-auth'
import { ApiError, legacyNull, withAuth, zOptId, zText } from '@/lib/api-handler'
import { z } from 'zod'
import { zFaelligkeitKategorie, zFaelligkeitTyp, zIntervallEinheit, zIntervallRhythmus, zIntervallWert, zNullableDate, zWarnungTage } from '@/lib/api-schemas'

const createSchema = z.object({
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
})

const listQuery = z.object({
  equipmentId: zOptId.optional(),
  transportId: zOptId.optional(),
  includeArchived: z.string().max(5).optional(),
})

export const GET = withAuth(
  async ({ db, query, tenant }) => {
    const { equipmentId, transportId } = query
    const includeArchived = query.includeArchived === '1'

    const items = await getFaelligkeiten(db, tenant.id, {
      includeArchived,
      equipmentId: equipmentId ?? undefined,
      transportId: transportId ?? undefined,
    })
    const res = NextResponse.json({ success: true, data: items })
    res.headers.set('Cache-Control', 'private, max-age=60, stale-while-revalidate=120')
    return res
  },
  { modul: 'wartung', route: 'GET /api/faelligkeiten', query: listQuery, permission: requireReadWartung }
)

export const POST = withAuth(
  async ({ db, body, tenant }) => {
    if (!body.name?.trim() || !body.typ) {
      return NextResponse.json({ error: 'Name und Typ erforderlich' }, { status: 400 })
    }

    // Ausrüstung/Fahrzeug eines anderen Teams verhält sich wie eine unbekannte ID (#403)
    if (!(await faelligkeitReferenzenImTeam(db, tenant.id, body))) {
      throw new ApiError(404, 'not_found', 'Gegenstand oder Fahrzeug nicht gefunden')
    }

    const item = await createFaelligkeit(db, tenant.id, {
      name: body.name.trim(),
      kategorie: body.kategorie,
      typ: body.typ,
      equipment_id: body.equipment_id,
      transport_id: body.transport_id,
      bezug_datum: body.bezug_datum,
      gueltig_bis: body.gueltig_bis,
      letzte_erledigung_am: body.letzte_erledigung_am,
      intervall_einheit: body.intervall_einheit,
      intervall_wert: body.intervall_wert,
      intervall_rhythmus: body.intervall_rhythmus,
      warnung_tage_vorher: body.warnung_tage_vorher,
      sicherheitsrelevant: body.sicherheitsrelevant,
      quittierung_erforderlich: body.quittierung_erforderlich,
      notizen: body.notizen,
    })
    if (!item) {
      return NextResponse.json({ error: 'Fälligkeit konnte nicht angelegt werden' }, { status: 500 })
    }
    return NextResponse.json({ success: true, data: item })
  },
  { modul: 'wartung', route: 'POST /api/faelligkeiten', schema: createSchema, permission: requireWriteWartung }
)
