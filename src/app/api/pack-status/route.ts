import { NextResponse } from 'next/server'
import { getPackStatus } from '@/lib/db/pack-status'
import { withAuth, zOptId } from '@/lib/api-handler'
import { requireUrlaubZugriff } from '@/lib/vacation-access'
import { z } from 'zod'

const getQuery = z.object({ vacationId: zOptId.optional() })

export const GET = withAuth(
  async ({ db, query, userContext, tenant }) => {
    const vacationId = query.vacationId
    if (!vacationId) {
      return NextResponse.json({ error: 'vacationId is required' }, { status: 400 })
    }

    await requireUrlaubZugriff(db, userContext, vacationId)
    const data = await getPackStatus(db, tenant.id, vacationId)

    if (!data) {
      return NextResponse.json({ error: 'Pack-Status nicht gefunden' }, { status: 404 })
    }

    return NextResponse.json({ success: true, data })
  },
  { route: 'GET /api/pack-status', query: getQuery, gast: true }
)
