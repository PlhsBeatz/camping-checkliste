import { NextResponse } from 'next/server'
import { getEmailsForStay } from '@/lib/booking-db'
import { ApiError, withAuth } from '@/lib/api-handler'
import { requireUrlaubZugriff, URLAUB_NICHT_GEFUNDEN } from '@/lib/vacation-access'

export const GET = withAuth<{ id: string }>(
  async ({ db, params, userContext, tenant }) => {
    // Station → Urlaub; ohne Zugriff auf den Urlaub wie unbekannt (404)
    const stay = await db
      .prepare('SELECT urlaub_id FROM urlaub_campingplaetze WHERE id = ? AND mandant_id = ?')
      .bind(params.id, tenant.id)
      .first<{ urlaub_id: string }>()
    if (!stay) throw new ApiError(404, 'not_found', URLAUB_NICHT_GEFUNDEN)
    await requireUrlaubZugriff(db, userContext, stay.urlaub_id)

    const emails = await getEmailsForStay(db, tenant.id, params.id)
    return NextResponse.json({ success: true, data: emails })
  },
  { route: 'GET /api/vacations/stays/[id]/emails', gast: true }
)
