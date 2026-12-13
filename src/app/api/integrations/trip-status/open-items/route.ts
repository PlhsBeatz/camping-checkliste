import { NextRequest, NextResponse } from 'next/server'
import { getDB, type CloudflareEnv } from '@/lib/db/client'
import { getPackingItems } from '@/lib/db/packing'
import { getVacation, getVacations } from '@/lib/db/vacations'
import { requireIntegrationAuth } from '@/lib/integration-auth'
import {
  computePackingProgress,
  findRelevantVacation,
  getDepartureDate,
} from '@/lib/trip-readiness'
import { serverError } from '@/lib/api-handler'
import { apiErrorResponse } from '@/lib/api-error-response'

export async function GET(request: NextRequest) {
  try {
    const auth = await requireIntegrationAuth(request)
    if (auth instanceof NextResponse) return auth

    const { searchParams } = new URL(request.url)
    const vacationId = searchParams.get('vacationId')

    const env = process.env as unknown as CloudflareEnv
    const db = await getDB(env)

    let vacation = vacationId ? await getVacation(db, auth.mandantId, vacationId) : null
    if (!vacation && !vacationId) {
      const all = await getVacations(db, auth.mandantId)
      vacation = findRelevantVacation(all)
    }

    if (!vacation) {
      return apiErrorResponse(404, 'not_found', 'Kein relevanter Urlaub gefunden')
    }

    const items = await getPackingItems(db, auth.mandantId, vacation.id)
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
  } catch (error: unknown) {
    return serverError(error, 'GET /api/integrations/trip-status/open-items')
  }
}
