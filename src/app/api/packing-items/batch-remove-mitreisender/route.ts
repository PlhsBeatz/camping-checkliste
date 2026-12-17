import { NextResponse } from 'next/server'
import { getCloudflareContext } from '@opennextjs/cloudflare'
import type { CloudflareEnv } from '@/lib/db/client'
import { getVacationIdsFromPackingItems } from '@/lib/db/packing'
import { removeMitreisenderFromPackingItem } from '@/lib/db/packing-mitreisende'
import { notifyPackingSyncChange } from '@/lib/packing-sync'
import { notifyIntegrationChange } from '@/lib/integration-events'
import { legacyNull, withAuth, zId, zOptId } from '@/lib/api-handler'
import { requireUrlaubZugriff } from '@/lib/vacation-access'
import { requireEntfernenErlaubt } from '@/lib/packliste-entfernen'

import { z } from 'zod'

const removeSchema = z.object({
  vacationId: zOptId.nullish().transform(legacyNull),
  removals: z
    .array(z.object({ packingItemId: zId, mitreisenderId: zId }))
    .max(2000)
    .nullish()
    .transform(legacyNull),
})

const MAX_BATCH_SIZE = 40

export const POST = withAuth(
  async ({ db, body, userContext, tenant }) => {
    const { vacationId, removals } = body
    if (!vacationId || !Array.isArray(removals) || removals.length === 0) {
      return NextResponse.json(
        { error: 'vacationId and removals required' },
        { status: 400 }
      )
    }
    if (removals.length > MAX_BATCH_SIZE) {
      return NextResponse.json(
        { error: `Maximal ${MAX_BATCH_SIZE} Entfernungen pro Anfrage` },
        { status: 400 }
      )
    }

    await requireUrlaubZugriff(db, userContext, vacationId)

    const packingItemIds = removals.map((r) => r.packingItemId).filter(Boolean)
    const vacationById = await getVacationIdsFromPackingItems(db, tenant.id, packingItemIds)
    await requireEntfernenErlaubt(db, userContext, tenant.id, vacationId, {
      zuordnungen: removals.filter((r) => vacationById.get(r.packingItemId) === vacationId),
    })


    let removed = 0
    let failed = 0

    for (const entry of removals) {
      const { packingItemId, mitreisenderId } = entry
      if (!packingItemId || !mitreisenderId) {
        failed += 1
        continue
      }
      if (vacationById.get(packingItemId) !== vacationId) {
        failed += 1
        continue
      }
      const success = await removeMitreisenderFromPackingItem(db, tenant.id, packingItemId, mitreisenderId)
      if (success) removed += 1
      else failed += 1
    }

    if (removed > 0) {
      const cfEnv = (await getCloudflareContext({ async: true })).env as unknown as CloudflareEnv
      await notifyPackingSyncChange(cfEnv, tenant.id, vacationId)
      await notifyIntegrationChange(cfEnv, tenant.id, vacationId)
    }

    return NextResponse.json({
      success: failed === 0,
      data: { removed, failed, total: removals.length },
    })
  },
  { route: 'POST /api/packing-items/batch-remove-mitreisender', schema: removeSchema }
)
