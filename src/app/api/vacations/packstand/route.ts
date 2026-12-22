import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withAuth, zId } from '@/lib/api-handler'
import { getPackingItemsForHub } from '@/lib/db/packing'
import { computePackingProgress, getDepartureDate } from '@/lib/trip-readiness'
import { requireUrlaubZugriff } from '@/lib/vacation-access'

const getQuery = z.object({ vacationId: zId })

/** Packfortschritt eines Urlaubs (nächster Urlaub in der Urlaubsliste) – gezählt wie auf „Heute“. */
export const GET = withAuth(
  async ({ db, query, userContext, tenant }) => {
    const { urlaub } = await requireUrlaubZugriff(db, userContext, query.vacationId)
    const items = await getPackingItemsForHub(db, tenant.id, urlaub.id)
    const { packed, total, percent } = computePackingProgress(items, getDepartureDate(urlaub))
    return NextResponse.json({ success: true, data: { packed, total, percent } })
  },
  { route: 'GET /api/vacations/packstand', query: getQuery }
)
