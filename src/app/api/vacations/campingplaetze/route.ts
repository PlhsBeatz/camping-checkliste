import { NextResponse } from 'next/server'
import {
  getCampingplaetzeForVacation,
  getPlaetzeDerUrlaube,
  setCampingplaetzeForVacation,
  type CampingStayInput,
} from '@/lib/db/campingplaetze'
import { getTeamR2 } from '@/lib/db/client'
import { getVacation } from '@/lib/db/vacations'
import { entferneVerwaisteMailOriginale, mailOriginaleDesUrlaubs } from '@/lib/booking-mail-loeschen'
import { refreshAllIcalCachesSafe } from '@/lib/integration-ical'
import { sichtbareUrlaube, requireUrlaubZugriff } from '@/lib/vacation-access'
import { ApiError, legacyNull, withAuth, zIdList, zOptId, zText, apiErrorResponse } from '@/lib/api-handler'
import { z } from 'zod'
import { zNullableDate } from '@/lib/api-schemas'

const listQuery = z.object({
  urlaubId: zOptId.optional(),
  vacationId: zOptId.optional(),
})

const staysSchema = z.object({
  urlaubId: zOptId.nullish().transform(legacyNull),
  vacationId: zOptId.nullish().transform(legacyNull),
  campingplatzIds: zIdList(100).nullish().transform(legacyNull),
  stays: z
    .array(
      z.object({
        id: zOptId.nullish().transform(legacyNull),
        stayId: zOptId.nullish().transform(legacyNull),
        campingplatzId: zOptId.nullish().transform(legacyNull),
        campingplatz_id: zOptId.nullish().transform(legacyNull),
        startDatum: zNullableDate,
        start_datum: zNullableDate,
        endDatum: zNullableDate,
        end_datum: zNullableDate,
        notizen: zText(5000).nullish(),
      })
    )
    .max(100)
    .nullish().transform(legacyNull),
})

export const GET = withAuth(
  async ({ db, query, userContext, tenant }) => {
    const vacationId = query.urlaubId || query.vacationId

    if (!vacationId) {
      // Ohne verknüpften Mitreisenden keine Urlaube (vorher sah man dann alle in der Liste)
      const sichtbar = sichtbareUrlaube(userContext)
      const byVacation = sichtbar
        ? await getPlaetzeDerUrlaube(db, tenant.id, {
            userId: userContext.userId,
            mitreisenderId: 'mitreisenderId' in sichtbar ? sichtbar.mitreisenderId : undefined,
          })
        : {}
      return NextResponse.json({ success: true, data: byVacation })
    }

    // Nur Urlaube mit Zugriff (vorher konnte jedes Mitglied die Stationen jedes Urlaubs lesen)
    await requireUrlaubZugriff(db, userContext, vacationId)
    const campingplaetze = await getCampingplaetzeForVacation(db, tenant.id, vacationId)
    return NextResponse.json({ success: true, data: campingplaetze })
  },
  { route: 'GET /api/vacations/campingplaetze', query: listQuery }
)

export const PUT = withAuth(
  async ({ db, env, body, tenant }) => {
    const vacationId = body.urlaubId || body.vacationId

    if (!vacationId) {
      return apiErrorResponse(400, 'validation', 'urlaubId/vacationId is required')
    }

    // Bevorzugt das neue Format mit Dauern; legacy `campingplatzIds` (ohne Datum) bleibt unterstützt.
    let stays: CampingStayInput[]
    if (Array.isArray(body.stays)) {
      stays = body.stays
        .map((s) => ({
          id: s.stayId ?? s.id ?? null,
          campingplatz_id: String(s.campingplatzId ?? s.campingplatz_id ?? ''),
          start_datum: s.startDatum ?? s.start_datum ?? null,
          end_datum: s.endDatum ?? s.end_datum ?? null,
          notizen: s.notizen ?? null,
        }))
        .filter((s) => s.campingplatz_id)
    } else {
      stays = (body.campingplatzIds ?? []).map((id) => ({ campingplatz_id: id }))
    }

    // Nur Urlaube des Teams; Plätze anderer Teams übergeht setCampingplaetzeForVacation (#403)
    if (!(await getVacation(db, tenant.id, vacationId))) {
      throw new ApiError(404, 'not_found', 'Urlaub nicht gefunden')
    }

    const mailOriginale = await mailOriginaleDesUrlaubs(db, tenant.id, vacationId)
    const ok = await setCampingplaetzeForVacation(db, tenant.id, vacationId, stays)
    if (!ok) {
      return apiErrorResponse(500, 'internal', 'Failed to set campingplaetze for vacation')
    }

    await entferneVerwaisteMailOriginale(db, () => getTeamR2(env, tenant.id), tenant.id, mailOriginale)

    const vacation = await getVacation(db, tenant.id, vacationId)
    await refreshAllIcalCachesSafe(db, tenant.id, 'ical after camping stays update')
    return NextResponse.json({ success: true, data: { vacation } })
  },
  { route: 'PUT /api/vacations/campingplaetze', schema: staysSchema, role: 'admin' }
)
