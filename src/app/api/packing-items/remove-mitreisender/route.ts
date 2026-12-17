import { NextResponse } from 'next/server'
import { getCloudflareContext } from '@opennextjs/cloudflare'
import type { CloudflareEnv } from '@/lib/db/client'
import { getVacationIdFromPackingItem } from '@/lib/db/packing'
import { removeMitreisenderFromPackingItem } from '@/lib/db/packing-mitreisende'
import { notifyPackingSyncChange } from '@/lib/packing-sync'
import { notifyIntegrationChange } from '@/lib/integration-events'
import { withAuth, zOptId } from '@/lib/api-handler'
import { requireUrlaubZugriff } from '@/lib/vacation-access'
import { requireEntfernenErlaubt } from '@/lib/packliste-entfernen'

import { z } from 'zod'

const deleteQuery = z.object({
  packingItemId: zOptId.optional(),
  mitreisenderId: zOptId.optional(),
})

export const DELETE = withAuth(
  async ({ db, query, userContext, tenant }) => {
    const { packingItemId, mitreisenderId } = query

    if (!packingItemId || !mitreisenderId) {
      return NextResponse.json(
        { success: false, error: 'packingItemId and mitreisenderId are required' },
        { status: 400 }
      )
    }

    const vacationId = await getVacationIdFromPackingItem(db, tenant.id, packingItemId)
    if (vacationId) {
      await requireUrlaubZugriff(db, userContext, vacationId)
      await requireEntfernenErlaubt(db, userContext, tenant.id, vacationId, {
        zuordnungen: [{ packingItemId, mitreisenderId }],
      })
    }


    const success = await removeMitreisenderFromPackingItem(db, tenant.id, packingItemId, mitreisenderId)

    if (!success) {
      return NextResponse.json(
        { success: false, error: 'Failed to remove mitreisender' },
        { status: 500 }
      )
    }
    if (vacationId) {
      const cfEnv = (await getCloudflareContext({ async: true })).env as unknown as CloudflareEnv
      await notifyPackingSyncChange(cfEnv, tenant.id, vacationId)
      await notifyIntegrationChange(cfEnv, tenant.id, vacationId)
    }

    return NextResponse.json({ success: true })
  },
  { route: 'DELETE /api/packing-items/remove-mitreisender', query: deleteQuery }
)
