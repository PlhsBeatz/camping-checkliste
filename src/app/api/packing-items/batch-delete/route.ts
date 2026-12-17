import { NextResponse } from 'next/server'
import { getCloudflareContext } from '@opennextjs/cloudflare'
import type { CloudflareEnv } from '@/lib/db/client'
import {
  deletePackingItemsBatch,
  getVacationIdsFromPackingItems,
  filterPackingItemIdsForVacation,
} from '@/lib/db/packing'
import { notifyPackingSyncChange } from '@/lib/packing-sync'
import { notifyIntegrationChange } from '@/lib/integration-events'
import { legacyNull, withAuth, zIdList, zOptId } from '@/lib/api-handler'
import { requireUrlaubZugriff } from '@/lib/vacation-access'
import { requireEntfernenErlaubt } from '@/lib/packliste-entfernen'

import { z } from 'zod'

const batchDeleteSchema = z.object({
  vacationId: zOptId.nullish().transform(legacyNull),
  itemIds: zIdList().nullish().transform(legacyNull),
})

const MAX_BATCH_SIZE = 40

export const POST = withAuth(
  async ({ db, body, userContext, tenant }) => {
    const { vacationId, itemIds } = body
    if (!vacationId || !Array.isArray(itemIds) || itemIds.length === 0) {
      return NextResponse.json({ error: 'vacationId and itemIds required' }, { status: 400 })
    }
    if (itemIds.length > MAX_BATCH_SIZE) {
      return NextResponse.json(
        { error: `Maximal ${MAX_BATCH_SIZE} Einträge pro Anfrage` },
        { status: 400 }
      )
    }

    await requireUrlaubZugriff(db, userContext, vacationId)

    const vacationById = await getVacationIdsFromPackingItems(db, tenant.id, itemIds)
    const validIds = filterPackingItemIdsForVacation(vacationById, itemIds, vacationId)
    await requireEntfernenErlaubt(db, userContext, tenant.id, vacationId, { eintraege: validIds })

    const failedLookup = itemIds.length - validIds.length

    const deleted = await deletePackingItemsBatch(db, tenant.id, validIds)
    const deletedCount = Math.min(deleted, validIds.length)
    const deleteFailed = validIds.length - deletedCount

    if (deletedCount > 0) {
      const cfEnv = (await getCloudflareContext({ async: true })).env as unknown as CloudflareEnv
      await notifyPackingSyncChange(cfEnv, tenant.id, vacationId)
      await notifyIntegrationChange(cfEnv, tenant.id, vacationId)
    }

    return NextResponse.json({
      success: failedLookup + deleteFailed === 0,
      data: {
        deleted: deletedCount,
        failed: failedLookup + deleteFailed,
        total: itemIds.length,
      },
    })
  },
  { route: 'POST /api/packing-items/batch-delete', schema: batchDeleteSchema }
)
