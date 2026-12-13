import { NextRequest, NextResponse } from 'next/server'
import { getDB, type CloudflareEnv } from '@/lib/db/client'
import { getPackingItems } from '@/lib/db/packing'
import { getVacations } from '@/lib/db/vacations'
import { requireIntegrationAuth } from '@/lib/integration-auth'
import {
  buildTripStatusPayload,
  findRelevantVacation,
  getDepartureDate,
} from '@/lib/trip-readiness'
import { serverError } from '@/lib/api-handler'

export async function GET(request: NextRequest) {
  try {
    const auth = await requireIntegrationAuth(request)
    if (auth instanceof NextResponse) return auth

    const env = process.env as unknown as CloudflareEnv
    const db = await getDB(env)
    const vacations = await getVacations(db, auth.mandantId)

    const summaries = await Promise.all(
      vacations.map(async (v) => {
        const items = await getPackingItems(db, auth.mandantId, v.id)
        const status = buildTripStatusPayload(v, items)
        return {
          id: v.id,
          titel: v.titel,
          startdatum: v.startdatum,
          abfahrtdatum: v.abfahrtdatum ?? null,
          enddatum: v.enddatum,
          departure_date: getDepartureDate(v),
          reiseziel_name: v.reiseziel_name,
          phase: status.phase,
          days_until_departure: status.days_until_departure,
          packing_percent: status.packing.percent,
          ready_to_depart: status.readiness.ready_to_depart,
        }
      })
    )

    const relevant = findRelevantVacation(vacations)

    return NextResponse.json({
      success: true,
      data: {
        schema_version: 2,
        relevant_vacation_id: relevant?.id ?? null,
        vacations: summaries,
      },
    })
  } catch (error: unknown) {
    return serverError(error, 'GET /api/integrations/vacations')
  }
}
