import { NextRequest, NextResponse } from 'next/server'
import {
  getCampingplaetzeForVacation,
  getCampingplaetzeForVacationsBatch,
  setCampingplaetzeForVacation,
  type CampingStayInput,
} from '@/lib/db/campingplaetze'
import { CloudflareEnv, getDB } from '@/lib/db/client'
import { getVacations, getVacation } from '@/lib/db/vacations'
import { requireAuth, requireAdmin } from '@/lib/api-auth'
import { isAdminRole } from '@/lib/auth'
import { refreshAllIcalCachesSafe } from '@/lib/integration-ical'
import { legacyNull, parseJsonBody, serverError, zIdList, zOptId, zText } from '@/lib/api-handler'
import { z } from 'zod'
import { zNullableDate } from '@/lib/api-schemas'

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


export async function GET(request: NextRequest) {
  try {
    const auth = await requireAuth(request)
    if (auth instanceof NextResponse) return auth
    const { userContext } = auth
    const { searchParams } = new URL(request.url)
    const vacationId = searchParams.get('urlaubId') || searchParams.get('vacationId')

    const env = process.env as unknown as CloudflareEnv
    const db = await getDB(env)

    if (!vacationId) {
      const mitreisenderFilter =
        !isAdminRole(userContext.role) && userContext.mitreisenderId
          ? userContext.mitreisenderId
          : undefined
      const vacations = await getVacations(db, mitreisenderFilter)
      const ids = vacations.map((v) => v.id)
      const byVacation = await getCampingplaetzeForVacationsBatch(db, ids)
      return NextResponse.json({ success: true, data: byVacation })
    }

    const campingplaetze = await getCampingplaetzeForVacation(db, vacationId)
    return NextResponse.json({ success: true, data: campingplaetze })
  } catch (error: unknown) {
    return serverError(error, 'GET /api/vacations/campingplaetze')
  }
}

export async function PUT(request: NextRequest) {
  try {
    const auth = await requireAuth(request)
    if (auth instanceof NextResponse) return auth
    const adminErr = requireAdmin(auth.userContext)
    if (adminErr) return adminErr

    const env = process.env as unknown as CloudflareEnv
    const db = await getDB(env)

    const parsedBody = await parseJsonBody(request, staysSchema)
    if (parsedBody instanceof NextResponse) return parsedBody
    const body = parsedBody.data

    const vacationId = body.urlaubId || body.vacationId

    if (!vacationId) {
      return NextResponse.json(
        { success: false, error: 'urlaubId/vacationId is required' },
        { status: 400 }
      )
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

    const ok = await setCampingplaetzeForVacation(db, vacationId, stays)
    if (!ok) {
      return NextResponse.json(
        { success: false, error: 'Failed to set campingplaetze for vacation' },
        { status: 500 }
      )
    }

    const vacation = await getVacation(db, vacationId)
    await refreshAllIcalCachesSafe(db, 'ical after camping stays update')
    return NextResponse.json({ success: true, data: { vacation } })
  } catch (error: unknown) {
    return serverError(error, 'PUT /api/vacations/campingplaetze')
  }
}

