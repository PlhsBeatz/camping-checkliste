import { NextResponse } from 'next/server'
import { getVerbrauchMessungen, createVerbrauchMessung, verbrauchReferenzenImTeam } from '@/lib/db/verbrauch'
import { requireWriteWartung, requireReadWartung } from '@/lib/api-auth'
import { verbrauchUebersichtCutoffYmd } from '@/lib/verbrauch-uebersicht'
import { ApiError, legacyNull, withAuth, zOptId, zText } from '@/lib/api-handler'
import { z } from 'zod'
import { zNullableDate } from '@/lib/api-schemas'

const createSchema = z.object({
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

const listQuery = z.object({
  typ: zText(100).optional(),
  urlaubId: zOptId.optional(),
  since: z.string().max(20).optional(),
  all: z.string().max(5).optional(),
  ereignisse: z.string().max(5).optional(),
})

export const GET = withAuth(
  async ({ db, query, tenant }) => {
    const typ = query.typ
    const urlaubId = query.urlaubId
    const sinceParam = query.since
    const all = query.all === '1'
    const withEreignisse = query.ereignisse !== '0'

    const sinceYmd = all
      ? undefined
      : sinceParam && /^\d{4}-\d{2}-\d{2}$/.test(sinceParam)
        ? sinceParam
        : verbrauchUebersichtCutoffYmd()

    const items = await getVerbrauchMessungen(db, tenant.id, {
      typ: typ ?? undefined,
      urlaubId: urlaubId ?? undefined,
      sinceYmd,
      withEreignisse,
    })
    return NextResponse.json({ success: true, data: items })
  },
  { modul: 'verbrauch', route: 'GET /api/verbrauch-messungen', query: listQuery, permission: requireReadWartung }
)

export const POST = withAuth(
  async ({ db, body, tenant }) => {
    if (!body.typ) {
      return NextResponse.json({ error: 'typ ist erforderlich' }, { status: 400 })
    }

    // Urlaub, Gegenstand oder Fahrzeug eines anderen Teams verhalten sich wie unbekannte IDs (#403)
    if (!(await verbrauchReferenzenImTeam(db, tenant.id, body))) {
      throw new ApiError(404, 'not_found', 'Urlaub, Gegenstand oder Fahrzeug nicht gefunden')
    }

    const item = await createVerbrauchMessung(db, tenant.id, body)
    if (!item) {
      return NextResponse.json(
        { error: 'Messung konnte nicht gespeichert werden (Medium aktiv?)' },
        { status: 400 }
      )
    }
    return NextResponse.json({ success: true, data: item })
  },
  { modul: 'verbrauch', route: 'POST /api/verbrauch-messungen', schema: createSchema, permission: requireWriteWartung }
)
