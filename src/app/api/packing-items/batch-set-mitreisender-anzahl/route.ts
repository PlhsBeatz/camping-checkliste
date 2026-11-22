import { NextRequest, NextResponse } from 'next/server'
import { getCloudflareContext } from '@opennextjs/cloudflare'
import { getDB, type CloudflareEnv } from '@/lib/db/client'
import { getMitreisendeForVacation } from '@/lib/db/mitreisende'
import { getVacationIdsFromPackingItems } from '@/lib/db/packing'
import { setMitreisenderAnzahl } from '@/lib/db/packing-mitreisende'
import { notifyPackingSyncChange } from '@/lib/packing-sync'
import { notifyIntegrationChange } from '@/lib/integration-events'
import { requireAuth } from '@/lib/api-auth'
import { canAccessVacation } from '@/lib/permissions'
import { logger } from '@/lib/logger'
import { legacyNull, parseJsonBody, serverError, zCount, zId, zOptId } from '@/lib/api-handler'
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
    .nullish().transform(legacyNull),
})

const MAX_BATCH_SIZE = 40

export async function POST(request: NextRequest) {
  try {
    const auth = await requireAuth(request)
    if (auth instanceof NextResponse) return auth

    const env = process.env as unknown as CloudflareEnv
    const db = await getDB(env)
    const parsedBody = await parseJsonBody(request, anzahlSchema)
    if (parsedBody instanceof NextResponse) return parsedBody
    const body = parsedBody.data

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

    const mitreisende = await getMitreisendeForVacation(db, vacationId)
    if (!canAccessVacation(auth.userContext, mitreisende.map((m) => m.id))) {
      return NextResponse.json({ error: 'Keine Berechtigung' }, { status: 403 })
    }

    const packingItemIds = updates.map((u) => u.packingItemId).filter(Boolean)
    const vacationById = await getVacationIdsFromPackingItems(db, packingItemIds)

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
      await notifyIntegrationChange(cfEnv, vacationId)
    }

    return NextResponse.json({
      success: failed === 0,
      data: { updated, failed, total: updates.length },
    })
  } catch (error) {
    logger.error('Error batch setting mitreisender anzahl', error, { route: '/api/packing-items/batch-set-mitreisender-anzahl' })
    return serverError(error, 'POST /api/packing-items/batch-set-mitreisender-anzahl')
  }
}
