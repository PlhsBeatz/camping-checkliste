import { NextRequest, NextResponse } from 'next/server'
import { getDB, type CloudflareEnv } from '@/lib/db/client'
import { requireAuth, requireAdmin } from '@/lib/api-auth'
import { updateCampingStayBooking } from '@/lib/booking-db'
import { parseJsonBody, serverError } from '@/lib/api-handler'
import { zStayBookingFields } from '@/lib/api-schemas'

const bookingSchema = zStayBookingFields


type RouteParams = { params: Promise<{ id: string }> }

export async function PATCH(request: NextRequest, { params }: RouteParams) {
  try {
    const auth = await requireAuth(request)
    if (auth instanceof NextResponse) return auth
    const adminErr = requireAdmin(auth.userContext)
    if (adminErr) return adminErr

    const { id: stayId } = await params
    const parsedBody = await parseJsonBody(request, bookingSchema)
    if (parsedBody instanceof NextResponse) return parsedBody
    const body = parsedBody.data

    const env = process.env as unknown as CloudflareEnv
    const db = await getDB(env)
    const ok = await updateCampingStayBooking(db, stayId, body)
    if (!ok) {
      return NextResponse.json(
        { success: false, error: 'Speichern fehlgeschlagen' },
        { status: 500 }
      )
    }
    return NextResponse.json({ success: true })
  } catch (error: unknown) {
    return serverError(error, 'PATCH /api/vacations/stays/[id]/booking')
  }
}
