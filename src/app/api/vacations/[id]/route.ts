import { NextResponse } from 'next/server'
import { getCampingplaetzeForVacation, getCampingStaysForVacation } from '@/lib/db/campingplaetze'
import { getMitreisendeForVacation } from '@/lib/db/mitreisende'
import { getVacation } from '@/lib/db/vacations'
import { canAccessVacation } from '@/lib/permissions'
import { getEmailsForStays } from '@/lib/booking-db'
import { withAuth } from '@/lib/api-handler'

export const GET = withAuth<{ id: string }>(
  async ({ db, params, userContext }) => {
    const { id } = params
    if (!id) {
      return NextResponse.json({ success: false, error: 'Fehlende ID' }, { status: 400 })
    }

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
  },
  { route: 'GET /api/vacations/[id]' }
)
