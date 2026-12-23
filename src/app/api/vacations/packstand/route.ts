import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withAuth, zId } from '@/lib/api-handler'
import { normalizeCalendarDate, todayInAppTimezone } from '@/lib/app-timezone'
import { getPackstand } from '@/lib/db/packing'
import { getDepartureDate } from '@/lib/trip-readiness'
import { requireUrlaubZugriff } from '@/lib/vacation-access'

const getQuery = z.object({ vacationId: zId })

/** Packfortschritt eines Urlaubs (nächster Urlaub in der Urlaubsliste) – gezählt wie auf „Heute“. */
export const GET = withAuth(
  async ({ db, query, userContext, tenant }) => {
    const { urlaub } = await requireUrlaubZugriff(db, userContext, query.vacationId)
    const abfahrt = getDepartureDate(urlaub)
    const istAbreisetag = !abfahrt || normalizeCalendarDate(abfahrt) === todayInAppTimezone()
    const data = await getPackstand(db, tenant.id, urlaub.id, { istAbreisetag })
    return NextResponse.json({ success: true, data })
  },
  { route: 'GET /api/vacations/packstand', query: getQuery }
)
