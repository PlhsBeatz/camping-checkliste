import { NextResponse } from 'next/server'
import { updateCampingStayBooking } from '@/lib/booking-db'
import { ApiError, withAuth, apiErrorResponse } from '@/lib/api-handler'
import { zStayBookingFields } from '@/lib/api-schemas'

const bookingSchema = zStayBookingFields

export const PATCH = withAuth<{ id: string }, typeof bookingSchema>(
  async ({ db, params, body, tenant }) => {
    const ok = await updateCampingStayBooking(db, tenant.id, params.id, body)
    if (ok === null) throw new ApiError(404, 'not_found', 'Aufenthalt nicht gefunden')
    if (!ok) {
      return apiErrorResponse(500, 'internal', 'Speichern fehlgeschlagen')
    }
    return NextResponse.json({ success: true })
  },
  { route: 'PATCH /api/vacations/stays/[id]/booking', schema: bookingSchema, role: 'admin' }
)
