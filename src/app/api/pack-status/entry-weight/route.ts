import { NextResponse } from 'next/server'
import { getCloudflareContext } from '@opennextjs/cloudflare'
import type { CloudflareEnv } from '@/lib/db/client'
import {
  getPackStatus,
  setPackEntryWeight,
  setPackEntryPersonWeight,
  clearPackEntryWeightOverride,
} from '@/lib/db/pack-status'
import { getVacationIdFromPackingItem } from '@/lib/db/packing'
import { notifyPackingSyncChange } from '@/lib/packing-sync'
import { notifyIntegrationChange } from '@/lib/integration-events'
import { logger } from '@/lib/logger'
import { legacyNull, withAuth, zOptId, zWeight, apiErrorResponse } from '@/lib/api-handler'
import { requireUrlaubZugriff } from '@/lib/vacation-access'
import { z } from 'zod'

const weightSchema = z.object({
  packEntryId: zOptId.nullish().transform(legacyNull),
  weight: zWeight.nullish().transform(legacyNull),
  scope: z.enum(['equipment', 'packlist']).nullish().transform(legacyNull),
  reset: z.boolean().nullish().transform(legacyNull),
  mitreisenderId: zOptId.nullish().transform(legacyNull),
})

async function broadcastWeightChange(
  mandantId: string,
  vacationId: string,
  options?: { equipmentChanged?: boolean }
): Promise<void> {
  try {
    const cfEnv = (await getCloudflareContext({ async: true })).env as unknown as CloudflareEnv
    await notifyPackingSyncChange(cfEnv, mandantId, vacationId)
    if (options?.equipmentChanged) {
      await notifyIntegrationChange(cfEnv, mandantId, vacationId)
    }
  } catch (err) {
    logger.warn('Weight change broadcast failed', err, { route: '/api/pack-status/entry-weight' })
  }
}

export const PATCH = withAuth(
  async ({ db, body, userContext, tenant }) => {
    const { packEntryId, weight, scope, reset, mitreisenderId } = body

    if (!packEntryId) {
      return apiErrorResponse(400, 'validation', 'packEntryId ist erforderlich')
    }

    const vacationId = await getVacationIdFromPackingItem(db, tenant.id, packEntryId)
    if (!vacationId) {
      return apiErrorResponse(404, 'not_found', 'Packlisteneintrag nicht gefunden')
    }

    await requireUrlaubZugriff(db, userContext, vacationId)

    if (reset) {
      const ok = await clearPackEntryWeightOverride(db, tenant.id, packEntryId, mitreisenderId)
      if (!ok) {
        return apiErrorResponse(400, 'validation', 'Gewicht konnte nicht zurückgesetzt werden')
      }
      const data = await getPackStatus(db, tenant.id, vacationId)
      await broadcastWeightChange(tenant.id, vacationId)
      return NextResponse.json({ success: true, data: data ?? undefined })
    }

    if (mitreisenderId) {
      if (weight == null || weight <= 0) {
        return apiErrorResponse(400, 'validation', 'weight (> 0) ist erforderlich')
      }
      const ok = await setPackEntryPersonWeight(db, tenant.id, packEntryId, mitreisenderId, weight)
      if (!ok) {
        return apiErrorResponse(400, 'validation', 'Gewicht konnte nicht gespeichert werden')
      }
      const data = await getPackStatus(db, tenant.id, vacationId)
      await broadcastWeightChange(tenant.id, vacationId)
      return NextResponse.json({ success: true, data: data ?? undefined })
    }

    if (weight == null || weight <= 0) {
      return apiErrorResponse(400, 'validation', 'weight (> 0) ist erforderlich')
    }
    if (scope !== 'equipment' && scope !== 'packlist') {
      return apiErrorResponse(400, 'validation', 'scope muss equipment oder packlist sein')
    }

    const ok = await setPackEntryWeight(db, tenant.id, packEntryId, weight, scope)
    if (!ok) {
      return apiErrorResponse(400, 'validation', 'Gewicht konnte nicht gespeichert werden')
    }

    const data = await getPackStatus(db, tenant.id, vacationId)
    if (!data) {
      return apiErrorResponse(404, 'not_found', 'Pack-Status nicht gefunden')
    }

    await broadcastWeightChange(tenant.id, vacationId, { equipmentChanged: scope === 'equipment' })
    return NextResponse.json({ success: true, data })
  },
  { route: 'PATCH /api/pack-status/entry-weight', schema: weightSchema }
)
