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
import { legacyNull, withAuth, zOptId, zWeight } from '@/lib/api-handler'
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
      return NextResponse.json({ error: 'packEntryId ist erforderlich' }, { status: 400 })
    }

    const vacationId = await getVacationIdFromPackingItem(db, tenant.id, packEntryId)
    if (!vacationId) {
      return NextResponse.json({ error: 'Packlisteneintrag nicht gefunden' }, { status: 404 })
    }

    await requireUrlaubZugriff(db, userContext, vacationId)

    if (reset) {
      const ok = await clearPackEntryWeightOverride(db, tenant.id, packEntryId, mitreisenderId)
      if (!ok) {
        return NextResponse.json({ error: 'Gewicht konnte nicht zurückgesetzt werden' }, { status: 400 })
      }
      const data = await getPackStatus(db, tenant.id, vacationId)
      await broadcastWeightChange(tenant.id, vacationId)
      return NextResponse.json({ success: true, data: data ?? undefined })
    }

    if (mitreisenderId) {
      if (weight == null || weight <= 0) {
        return NextResponse.json({ error: 'weight (> 0) ist erforderlich' }, { status: 400 })
      }
      const ok = await setPackEntryPersonWeight(db, tenant.id, packEntryId, mitreisenderId, weight)
      if (!ok) {
        return NextResponse.json({ error: 'Gewicht konnte nicht gespeichert werden' }, { status: 400 })
      }
      const data = await getPackStatus(db, tenant.id, vacationId)
      await broadcastWeightChange(tenant.id, vacationId)
      return NextResponse.json({ success: true, data: data ?? undefined })
    }

    if (weight == null || weight <= 0) {
      return NextResponse.json({ error: 'weight (> 0) ist erforderlich' }, { status: 400 })
    }
    if (scope !== 'equipment' && scope !== 'packlist') {
      return NextResponse.json({ error: 'scope muss equipment oder packlist sein' }, { status: 400 })
    }

    const ok = await setPackEntryWeight(db, tenant.id, packEntryId, weight, scope)
    if (!ok) {
      return NextResponse.json({ error: 'Gewicht konnte nicht gespeichert werden' }, { status: 400 })
    }

    const data = await getPackStatus(db, tenant.id, vacationId)
    if (!data) {
      return NextResponse.json({ error: 'Pack-Status nicht gefunden' }, { status: 404 })
    }

    await broadcastWeightChange(tenant.id, vacationId, { equipmentChanged: scope === 'equipment' })
    return NextResponse.json({ success: true, data })
  },
  { route: 'PATCH /api/pack-status/entry-weight', schema: weightSchema }
)
