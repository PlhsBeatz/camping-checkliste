import { NextResponse } from 'next/server'
import { getCloudflareContext } from '@opennextjs/cloudflare'
import type { CloudflareEnv } from '@/lib/db/client'
import { getVacationIdsFromPackingItems } from '@/lib/db/packing'
import { setMitreisenderAnzahl } from '@/lib/db/packing-mitreisende'
import { notifyPackingSyncChange } from '@/lib/packing-sync'
import { notifyIntegrationChange } from '@/lib/integration-events'
import { legacyNull, withAuth, zCount, zId, zOptId } from '@/lib/api-handler'
import { requireUrlaubZugriff } from '@/lib/vacation-access'
import { z } from 'zod'

const anzahlSchema = z.object({
  vacationId: zOptId.nullish().transform(legacyNull),
  updates: z
    .array(
      z.object({
        packingItemId: zId,
        mitreisenderId: zId,
        anzahl: zCount,
        transportId: zOptId.nullish(),
      })
    )
    .max(2000)
    .nullish()
    .transform(legacyNull),
})

const MAX_BATCH_SIZE = 40

export const POST = withAuth(
  async ({ db, body, userContext, tenant }) => {
    const { vacationId, updates } = body
    if (!vacationId || !Array.isArray(updates) || updates.length === 0) {
      return NextResponse.json(
        { error: 'vacationId and updates required' },
        { status: 400 }
      )
    }
    if (updates.length > MAX_BATCH_SIZE) {
      return NextResponse.json(
        { error: `Maximal ${MAX_BATCH_SIZE} Aktualisierungen pro Anfrage` },
        { status: 400 }
      )
    }

    await requireUrlaubZugriff(db, userContext, vacationId)

    const packingItemIds = updates.map((u) => u.packingItemId).filter(Boolean)
    const vacationById = await getVacationIdsFromPackingItems(db, tenant.id, packingItemIds)

    let updated = 0
    let failed = 0

    for (const entry of updates) {
      const { packingItemId, mitreisenderId, anzahl, transportId } = entry
      if (!packingItemId || !mitreisenderId || anzahl === undefined || anzahl < 0) {
        failed += 1
        continue
      }
      if (vacationById.get(packingItemId) !== vacationId) {
        failed += 1
        continue
      }
      const success = await setMitreisenderAnzahl(
        db,
        tenant.id,
        packingItemId,
        mitreisenderId,
        anzahl,
        transportId
      )
      if (success) updated += 1
      else failed += 1
    }

    if (updated > 0) {
      const cfEnv = (await getCloudflareContext({ async: true })).env as unknown as CloudflareEnv
      await notifyPackingSyncChange(cfEnv, vacationId)
      await notifyIntegrationChange(cfEnv, tenant.id, vacationId)
    }

    return NextResponse.json({
      success: failed === 0,
      data: { updated, failed, total: updates.length },
    })
  },
  { route: 'POST /api/packing-items/batch-set-mitreisender-anzahl', schema: anzahlSchema, gast: true }
)
