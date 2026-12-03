import { NextResponse } from 'next/server'
import { updateCampingStayBooking } from '@/lib/booking-db'
import { withAuth } from '@/lib/api-handler'
import { zStayBookingFields } from '@/lib/api-schemas'

const bookingSchema = zStayBookingFields

export const PATCH = withAuth<{ id: string }, typeof bookingSchema>(
  async ({ db, params, body }) => {
    const ok = await updateCampingStayBooking(db, params.id, body)
    if (!ok) {
      return NextResponse.json(
        { success: false, error: 'Speichern fehlgeschlagen' },
        { status: 500 }
      )
    }
    return NextResponse.json({ success: true })
  },
  { route: 'PATCH /api/vacations/stays/[id]/booking', schema: bookingSchema, role: 'admin' }
)
