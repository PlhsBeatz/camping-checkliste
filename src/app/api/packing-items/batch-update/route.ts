import { NextResponse } from 'next/server'
import { getCloudflareContext } from '@opennextjs/cloudflare'
import type { CloudflareEnv } from '@/lib/db/client'
import {
  getVacationIdsFromPackingItems,
  filterPackingItemIdsForVacation,
  updatePackingItemsBatch,
} from '@/lib/db/packing'
import { notifyPackingSyncChange } from '@/lib/packing-sync'
import { notifyIntegrationChange } from '@/lib/integration-events'
import { legacyNull, withAuth, zCount, zIdList, zOptId, zText } from '@/lib/api-handler'
import { requireUrlaubZugriff } from '@/lib/vacation-access'
import { z } from 'zod'

const batchUpdateSchema = z.object({
  vacationId: zOptId.nullish().transform(legacyNull),
  itemIds: zIdList().nullish().transform(legacyNull),
  patch: z
    .object({
      transport_id: zOptId.nullish(),
      bemerkung: zText(2000).nullish(),
      anzahl: zCount.nullish().transform(legacyNull),
    })
    .nullish()
    .transform(legacyNull),
})

const MAX_BATCH_SIZE = 40

type BulkPatch = {
  transport_id?: string | null
  bemerkung?: string | null
  anzahl?: number
}

export const PATCH = withAuth(
  async ({ db, body, userContext, tenant }) => {
    const { vacationId, itemIds, patch } = body
    if (!vacationId || !Array.isArray(itemIds) || itemIds.length === 0 || !patch) {
      return NextResponse.json(
        { error: 'vacationId, itemIds and patch required' },
        { status: 400 }
      )
    }
    if (itemIds.length > MAX_BATCH_SIZE) {
      return NextResponse.json(
        { error: `Maximal ${MAX_BATCH_SIZE} Einträge pro Anfrage` },
        { status: 400 }
      )
    }

    const patchKeys = Object.keys(patch) as (keyof BulkPatch)[]
    if (patchKeys.length === 0) {
      return NextResponse.json({ error: 'patch must contain at least one field' }, { status: 400 })
    }

    await requireUrlaubZugriff(db, userContext, vacationId)

    const updates: BulkPatch = {}
    if ('transport_id' in patch) updates.transport_id = patch.transport_id ?? null
    if ('bemerkung' in patch) updates.bemerkung = patch.bemerkung ?? null
    if ('anzahl' in patch && patch.anzahl !== undefined) updates.anzahl = patch.anzahl

    const vacationById = await getVacationIdsFromPackingItems(db, tenant.id, itemIds)
    const validIds = filterPackingItemIdsForVacation(vacationById, itemIds, vacationId)
    const failed = itemIds.length - validIds.length

    const updated = await updatePackingItemsBatch(db, tenant.id, validIds, updates)
    // updatePackingItemsBatch zählt DB-changes (normal+temp); max. 1 pro ID erwartet
    const updatedCount = Math.min(updated, validIds.length)
    const updateFailed = validIds.length - updatedCount

    if (updatedCount > 0) {
      const cfEnv = (await getCloudflareContext({ async: true })).env as unknown as CloudflareEnv
      await notifyPackingSyncChange(cfEnv, vacationId)
      await notifyIntegrationChange(cfEnv, tenant.id, vacationId)
    }

    return NextResponse.json({
      success: failed + updateFailed === 0,
      data: {
        updated: updatedCount,
        failed: failed + updateFailed,
        total: itemIds.length,
      },
    })
  },
  { route: 'PATCH /api/packing-items/batch-update', schema: batchUpdateSchema, gast: true }
)
