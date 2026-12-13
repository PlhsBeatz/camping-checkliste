import { NextResponse } from 'next/server'
import { getPackingItems } from '@/lib/db/packing'
import { getVacation, getVacations } from '@/lib/db/vacations'
import { getWartungStatusForIntegration } from '@/lib/db/wartung'
import {
  buildTripStatusPayload,
  computePackingProgress,
  findRelevantVacation,
  getDepartureDate,
} from '@/lib/trip-readiness'
import { withAuth, zOptId, zText } from '@/lib/api-handler'
import { requireManageIntegrations } from '@/lib/api-auth'
import { z } from 'zod'

const ENDPOINTS = ['trip-status', 'open-items', 'vacations', 'wartung-status'] as const
type PreviewEndpoint = (typeof ENDPOINTS)[number]

const previewQuery = z.object({ endpoint: zText(50).optional(), vacationId: zOptId.optional() })

function isPreviewEndpoint(v: string | null): v is PreviewEndpoint {
  return v != null && (ENDPOINTS as readonly string[]).includes(v)
}

export const GET = withAuth(
  async ({ db, query, tenant }) => {
    const endpoint = query.endpoint ?? null
    const vacationId = query.vacationId ?? null

    if (!isPreviewEndpoint(endpoint)) {
      return NextResponse.json(
        { error: 'endpoint muss trip-status, open-items, vacations oder wartung-status sein' },
        { status: 400 }
      )
    }

    if (endpoint === 'wartung-status') {
      const data = await getWartungStatusForIntegration(db, tenant.id)
      return NextResponse.json({ success: true, data: { schema_version: 1, ...data } })
    }

    if (endpoint === 'vacations') {
      const vacations = await getVacations(db, tenant.id)
      const summaries = await Promise.all(
        vacations.map(async (v) => {
          const items = await getPackingItems(db, tenant.id, v.id)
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
      return NextResponse.json({
        success: true,
        data: {
          schema_version: 2,
          relevant_vacation_id: findRelevantVacation(vacations)?.id ?? null,
          vacations: summaries,
        },
      })
    }

    let vacation = vacationId ? await getVacation(db, tenant.id, vacationId) : null
    if (!vacation && !vacationId) {
      const all = await getVacations(db, tenant.id)
      vacation = findRelevantVacation(all)
    }
    if (!vacation) {
      return NextResponse.json({ error: 'Kein relevanter Urlaub gefunden' }, { status: 404 })
    }

    const items = await getPackingItems(db, tenant.id, vacation.id)

    if (endpoint === 'open-items') {
      const departureDate = getDepartureDate(vacation)
      const progress = computePackingProgress(items, departureDate)
      return NextResponse.json({
        success: true,
        data: {
          schema_version: 1,
          vacation_id: vacation.id,
          open_items: progress.openItems,
          open_items_count: progress.open_items_count,
        },
      })
    }

    return NextResponse.json({
      success: true,
      data: buildTripStatusPayload(vacation, items),
    })
  },
  { route: 'GET /api/integrations/preview', permission: requireManageIntegrations, query: previewQuery }
)
