import { NextResponse } from 'next/server'
import { getCloudflareContext } from '@opennextjs/cloudflare'
import type { CloudflareEnv } from '@/lib/db/client'
import { getVacationIdFromPackingItem } from '@/lib/db/packing'
import { setMitreisenderAnzahl } from '@/lib/db/packing-mitreisende'
import { notifyPackingSyncChange } from '@/lib/packing-sync'
import { notifyIntegrationChange } from '@/lib/integration-events'
import { legacyNull, withAuth, zCount, zOptId, apiErrorResponse } from '@/lib/api-handler'
import { requireUrlaubZugriff } from '@/lib/vacation-access'
import { z } from 'zod'

const setAnzahlSchema = z.object({
  packingItemId: zOptId.nullish().transform(legacyNull),
  mitreisenderId: zOptId.nullish().transform(legacyNull),
  anzahl: zCount.nullish().transform(legacyNull),
  transportId: zOptId.nullish(),
})

export const PUT = withAuth(
  async ({ db, body, userContext, tenant }) => {
    const { packingItemId, mitreisenderId, anzahl, transportId } = body

    if (!packingItemId || !mitreisenderId || anzahl === undefined || anzahl < 0) {
      return apiErrorResponse(400, 'validation', 'packingItemId, mitreisenderId and anzahl (>= 0) are required')
    }

    const vacationId = await getVacationIdFromPackingItem(db, tenant.id, packingItemId)
    if (vacationId) {
      await requireUrlaubZugriff(db, userContext, vacationId)
    }

    const success = await setMitreisenderAnzahl(db, tenant.id, packingItemId, mitreisenderId, anzahl, transportId)

    if (!success) {
      return apiErrorResponse(400, 'validation', 'Failed to set anzahl or mitreisender not found')
    }

    if (vacationId) {
      const cfEnv = (await getCloudflareContext({ async: true })).env as unknown as CloudflareEnv
      await notifyPackingSyncChange(cfEnv, tenant.id, vacationId)
      await notifyIntegrationChange(cfEnv, tenant.id, vacationId)
    }

    return NextResponse.json({ success: true })
  },
  { route: 'PUT /api/packing-items/set-mitreisender-anzahl', schema: setAnzahlSchema }
)
