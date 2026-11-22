import { NextRequest, NextResponse } from 'next/server'
import { getCloudflareContext } from '@opennextjs/cloudflare'
import { getDB, CloudflareEnv } from '@/lib/db/client'
import { getMitreisendeForVacation } from '@/lib/db/mitreisende'
import {
  getPackStatus,
  setPackEntryWeight,
  setPackEntryPersonWeight,
  clearPackEntryWeightOverride,
} from '@/lib/db/pack-status'
import { getVacationIdFromPackingItem } from '@/lib/db/packing'
import { requireAuth } from '@/lib/api-auth'
import { canAccessVacation } from '@/lib/permissions'
import { notifyPackingSyncChange } from '@/lib/packing-sync'
import { notifyIntegrationChange } from '@/lib/integration-events'
import { logger } from '@/lib/logger'
import { legacyNull, parseJsonBody, serverError, zOptId, zWeight } from '@/lib/api-handler'
import { z } from 'zod'

const weightSchema = z.object({
  packEntryId: zOptId.nullish().transform(legacyNull),
  weight: zWeight.nullish().transform(legacyNull),
  scope: z.enum(['equipment', 'packlist']).nullish().transform(legacyNull),
  reset: z.boolean().nullish().transform(legacyNull),
  mitreisenderId: zOptId.nullish().transform(legacyNull),
})


async function broadcastWeightChange(
  vacationId: string,
  options?: { equipmentChanged?: boolean }
): Promise<void> {
  try {
    const cfEnv = (await getCloudflareContext({ async: true })).env as unknown as CloudflareEnv
    await notifyPackingSyncChange(cfEnv, vacationId)
    if (options?.equipmentChanged) {
      await notifyIntegrationChange(cfEnv, vacationId)
    }
  } catch (err) {
    logger.warn('Weight change broadcast failed', err, { route: '/api/pack-status/entry-weight' })
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const auth = await requireAuth(request)
    if (auth instanceof NextResponse) return auth

    const parsedBody = await parseJsonBody(request, weightSchema)
    if (parsedBody instanceof NextResponse) return parsedBody
    const body = parsedBody.data
    const { packEntryId, weight, scope, reset, mitreisenderId } = body

    if (!packEntryId) {
      return NextResponse.json({ error: 'packEntryId ist erforderlich' }, { status: 400 })
    }

    const env = process.env as unknown as CloudflareEnv
    const db = await getDB(env)

    const vacationId = await getVacationIdFromPackingItem(db, packEntryId)
    if (!vacationId) {
      return NextResponse.json({ error: 'Packlisteneintrag nicht gefunden' }, { status: 404 })
    }

    const mitreisende = await getMitreisendeForVacation(db, vacationId)
    if (!canAccessVacation(auth.userContext, mitreisende.map((m) => m.id))) {
      return NextResponse.json({ error: 'Keine Berechtigung' }, { status: 403 })
    }

    if (reset) {
      const ok = await clearPackEntryWeightOverride(db, packEntryId, mitreisenderId)
      if (!ok) {
        return NextResponse.json({ error: 'Gewicht konnte nicht zurückgesetzt werden' }, { status: 400 })
      }
      const data = await getPackStatus(db, vacationId)
      await broadcastWeightChange(vacationId)
      return NextResponse.json({ success: true, data: data ?? undefined })
    }

    if (mitreisenderId) {
      if (weight == null || weight <= 0) {
        return NextResponse.json({ error: 'weight (> 0) ist erforderlich' }, { status: 400 })
      }
      const ok = await setPackEntryPersonWeight(db, packEntryId, mitreisenderId, weight)
      if (!ok) {
        return NextResponse.json({ error: 'Gewicht konnte nicht gespeichert werden' }, { status: 400 })
      }
      const data = await getPackStatus(db, vacationId)
      await broadcastWeightChange(vacationId)
      return NextResponse.json({ success: true, data: data ?? undefined })
    }

    if (weight == null || weight <= 0) {
      return NextResponse.json({ error: 'weight (> 0) ist erforderlich' }, { status: 400 })
    }
    if (scope !== 'equipment' && scope !== 'packlist') {
      return NextResponse.json({ error: 'scope muss equipment oder packlist sein' }, { status: 400 })
    }

    const ok = await setPackEntryWeight(db, packEntryId, weight, scope)
    if (!ok) {
      return NextResponse.json({ error: 'Gewicht konnte nicht gespeichert werden' }, { status: 400 })
    }

    const data = await getPackStatus(db, vacationId)
    if (!data) {
      return NextResponse.json({ error: 'Pack-Status nicht gefunden' }, { status: 404 })
    }

    await broadcastWeightChange(vacationId, { equipmentChanged: scope === 'equipment' })
    return NextResponse.json({ success: true, data })
  } catch (error: unknown) {
    return serverError(error, 'PATCH /api/pack-status/entry-weight')
  }
}
