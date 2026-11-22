import { NextRequest, NextResponse } from 'next/server'
import { getCloudflareContext } from '@opennextjs/cloudflare'
import { getDB, type CloudflareEnv } from '@/lib/db/client'
import { getMitreisendeForVacation } from '@/lib/db/mitreisende'
import { getVacationIdsFromPackingItems } from '@/lib/db/packing'
import { removeMitreisenderFromPackingItem } from '@/lib/db/packing-mitreisende'
import { notifyPackingSyncChange } from '@/lib/packing-sync'
import { notifyIntegrationChange } from '@/lib/integration-events'
import { requireAuth } from '@/lib/api-auth'
import { canAccessVacation } from '@/lib/permissions'
import { logger } from '@/lib/logger'
import { legacyNull, parseJsonBody, serverError, zId, zOptId } from '@/lib/api-handler'
import { z } from 'zod'

const removeSchema = z.object({
  vacationId: zOptId.nullish().transform(legacyNull),
  removals: z.array(z.object({ packingItemId: zId, mitreisenderId: zId })).max(2000).nullish().transform(legacyNull),
})

const MAX_BATCH_SIZE = 40

export async function POST(request: NextRequest) {
  try {
    const auth = await requireAuth(request)
    if (auth instanceof NextResponse) return auth

    const env = process.env as unknown as CloudflareEnv
    const db = await getDB(env)
    const parsedBody = await parseJsonBody(request, removeSchema)
    if (parsedBody instanceof NextResponse) return parsedBody
    const body = parsedBody.data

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

    const mitreisende = await getMitreisendeForVacation(db, vacationId)
    if (!canAccessVacation(auth.userContext, mitreisende.map((m) => m.id))) {
      return NextResponse.json({ error: 'Keine Berechtigung' }, { status: 403 })
    }

    const packingItemIds = removals.map((r) => r.packingItemId).filter(Boolean)
    const vacationById = await getVacationIdsFromPackingItems(db, packingItemIds)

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
      const success = await removeMitreisenderFromPackingItem(db, packingItemId, mitreisenderId)
      if (success) removed += 1
      else failed += 1
    }

    if (removed > 0) {
      const cfEnv = (await getCloudflareContext({ async: true })).env as unknown as CloudflareEnv
      await notifyPackingSyncChange(cfEnv, vacationId)
      await notifyIntegrationChange(cfEnv, vacationId)
    }

    return NextResponse.json({
      success: failed === 0,
      data: { removed, failed, total: removals.length },
    })
  } catch (error) {
    logger.error('Error batch removing mitreisender', error, { route: '/api/packing-items/batch-remove-mitreisender' })
    return serverError(error, 'POST /api/packing-items/batch-remove-mitreisender')
  }
}
