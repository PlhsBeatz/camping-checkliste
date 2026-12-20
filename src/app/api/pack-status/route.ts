import { NextResponse } from 'next/server'
import { getPackStatus } from '@/lib/db/pack-status'
import { withAuth, zOptId, apiErrorResponse } from '@/lib/api-handler'
import { requireUrlaubZugriff } from '@/lib/vacation-access'
import { z } from 'zod'

const getQuery = z.object({ vacationId: zOptId.optional() })

export const GET = withAuth(
  async ({ db, query, userContext, tenant }) => {
    const vacationId = query.vacationId
    if (!vacationId) {
      return apiErrorResponse(400, 'validation', 'vacationId is required')
    }

    await requireUrlaubZugriff(db, userContext, vacationId)
    const data = await getPackStatus(db, tenant.id, vacationId)

    if (!data) {
      return apiErrorResponse(404, 'not_found', 'Pack-Status nicht gefunden')
    }

    return NextResponse.json({ success: true, data })
  },
  { route: 'GET /api/pack-status', query: getQuery }
)
