import { NextResponse } from 'next/server'
import { getCampingplaetzeForVacation } from '@/lib/db/campingplaetze'
import { getEquipmentByTags } from '@/lib/db/tags'
import { seasonTagIdsForVacation } from '@/lib/packing-season-tags'
import { getPackingPatternSnapshot } from '@/lib/packing-patterns'
import { listSmartSuggestions } from '@/lib/smart-suggestions'
import {
  itemFitsTargetTrip,
  loadItemTripOccurrences,
  loadTripPackProfiles,
  profileFromVacation,
} from '@/lib/packing-trip-match'
import { withAuth, zOptId } from '@/lib/api-handler'
import { requireUrlaubZugriff } from '@/lib/vacation-access'
import { z } from 'zod'

const hintsQuery = z.object({ vacationId: zOptId.optional() })

export const GET = withAuth(
  async ({ db, query, userContext, tenant }) => {
    const vacationId = query.vacationId
    if (!vacationId) {
      return NextResponse.json({ success: false, error: 'vacationId erforderlich' }, { status: 400 })
    }
    const { urlaub: vacation } = await requireUrlaubZugriff(db, userContext, vacationId)
    const [tagIds, snapshot, suggestions] = await Promise.all([
      seasonTagIdsForVacation(db, tenant.id, vacationId),
      getPackingPatternSnapshot(db, tenant.id),
      listSmartSuggestions(db, tenant.id, { status: 'open', kontextId: vacationId }),
    ])
    const packingHints = suggestions.filter(
      (s) => s.kind === 'packing_add' || s.kind === 'packing_copack' || s.kind === 'temp_promote'
    )
    const covered = await getEquipmentByTags(db, tenant.id, tagIds, true)
    const coveredIds = new Set(covered.map((item) => item.id))
    let frequentAdds = (snapshot?.frequent_adds ?? []).filter(
      (add) => !coveredIds.has(add.gegenstand_id)
    )
    if (vacation) {
      const trips = await loadTripPackProfiles(db, tenant.id)
      const itemOcc = await loadItemTripOccurrences(db, trips)
      const places = await getCampingplaetzeForVacation(db, tenant.id, vacation.id)
      const target = trips.get(vacation.id) ?? profileFromVacation(
        vacation,
        places.map((p) => p.land)
      )
      const allTrips = [...trips.values()]
      frequentAdds = frequentAdds.filter((add) => {
        const fit = itemFitsTargetTrip(target, itemOcc.get(add.gegenstand_id) ?? [], allTrips)
        return fit.ok
      })
    }
    return NextResponse.json({
      success: true,
      data: {
        seasonTagIds: tagIds,
        packingHints,
        frequentAdds,
        tempRepeats: snapshot?.temp_repeats ?? [],
      },
    })
  },
  { route: 'GET /api/suggestions/packing-hints', query: hintsQuery }
)
