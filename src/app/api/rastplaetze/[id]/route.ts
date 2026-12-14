import { NextResponse } from 'next/server'
import { getRastplatzById } from '@/lib/db/rastplaetze'
import { withAuth } from '@/lib/api-handler'

export const GET = withAuth<{ id: string }>(
  async ({ db, params, tenant }) => {
    const rastplatz = await getRastplatzById(db, tenant.id, params.id)
    if (!rastplatz) {
      return NextResponse.json({ success: false, error: 'Nicht gefunden' }, { status: 404 })
    }

    return NextResponse.json({ success: true, data: rastplatz })
  },
  { route: 'GET /api/rastplaetze/[id]' }
)
