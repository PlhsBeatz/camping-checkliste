import { NextResponse } from 'next/server'
import { getCampingplaetzeForVacation, getCampingStaysForVacation } from '@/lib/db/campingplaetze'
import { getMitreisendeForVacation } from '@/lib/db/mitreisende'
import { requireUrlaubZugriff } from '@/lib/vacation-access'
import { getEmailsForStays } from '@/lib/booking-db'
import { withAuth, apiErrorResponse } from '@/lib/api-handler'

export const GET = withAuth<{ id: string }>(
  async ({ db, params, userContext, tenant }) => {
    const { id } = params
    if (!id) {
      return apiErrorResponse(400, 'validation', 'Fehlende ID')
    }

    const { urlaub: vacation } = await requireUrlaubZugriff(db, userContext, id)

    const [mitreisende, campingplaetze, stays] = await Promise.all([
      getMitreisendeForVacation(db, tenant.id, id),
      getCampingplaetzeForVacation(db, tenant.id, id),
      getCampingStaysForVacation(db, tenant.id, id),
    ])

    const stayEmails = await getEmailsForStays(
      db, tenant.id,
      stays.map((stay) => stay.id)
    )

    return NextResponse.json({
      success: true,
      data: { vacation, mitreisende, campingplaetze, stays, stayEmails },
    })
  },
  { route: 'GET /api/vacations/[id]' }
)
