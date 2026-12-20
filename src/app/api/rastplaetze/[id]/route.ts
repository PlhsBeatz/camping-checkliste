import { NextResponse } from 'next/server'
import { getRastplatzById } from '@/lib/db/rastplaetze'
import { withAuth, apiErrorResponse } from '@/lib/api-handler'

export const GET = withAuth<{ id: string }>(
  async ({ db, params, tenant }) => {
    const rastplatz = await getRastplatzById(db, tenant.id, params.id)
    if (!rastplatz) {
      return apiErrorResponse(404, 'not_found', 'Nicht gefunden')
    }

    return NextResponse.json({ success: true, data: rastplatz })
  },
  { route: 'GET /api/rastplaetze/[id]' }
)
