import { NextRequest, NextResponse } from 'next/server'
import { getCampingplaetzeForVacation, getCampingStaysForVacation } from '@/lib/db/campingplaetze'
import { CloudflareEnv, getDB } from '@/lib/db/client'
import { getMitreisendeForVacation } from '@/lib/db/mitreisende'
import { getVacation } from '@/lib/db/vacations'
import { requireAuth } from '@/lib/api-auth'
import { canAccessVacation } from '@/lib/permissions'
import { getEmailsForStays } from '@/lib/booking-db'
import { serverError } from '@/lib/api-handler'

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireAuth(request)
    if (auth instanceof NextResponse) return auth
    const { userContext } = auth

    const { id } = await context.params
    if (!id) {
      return NextResponse.json({ success: false, error: 'Fehlende ID' }, { status: 400 })
    }

    const env = process.env as unknown as CloudflareEnv
    const db = await getDB(env)

    const vacation = await getVacation(db, id)
    if (!vacation) {
      return NextResponse.json({ success: false, error: 'Nicht gefunden' }, { status: 404 })
    }

    const [mitreisende, campingplaetze, stays] = await Promise.all([
      getMitreisendeForVacation(db, id),
      getCampingplaetzeForVacation(db, id),
      getCampingStaysForVacation(db, id),
    ])

    if (!canAccessVacation(userContext, mitreisende.map((m) => m.id))) {
      return NextResponse.json({ success: false, error: 'Kein Zugriff' }, { status: 403 })
    }

    const stayEmails = await getEmailsForStays(
      db,
      stays.map((stay) => stay.id)
    )

    return NextResponse.json({
      success: true,
      data: { vacation, mitreisende, campingplaetze, stays, stayEmails },
    })
  } catch (error: unknown) {
    return serverError(error, 'GET /api/vacations/[id]')
  }
}
