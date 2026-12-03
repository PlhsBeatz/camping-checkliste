import { NextResponse } from 'next/server'
import { getEmailsForStay } from '@/lib/booking-db'
import { withAuth } from '@/lib/api-handler'

export const GET = withAuth<{ id: string }>(
  async ({ db, params }) => {
    const emails = await getEmailsForStay(db, params.id)
    return NextResponse.json({ success: true, data: emails })
  },
  { route: 'GET /api/vacations/stays/[id]/emails' }
)
