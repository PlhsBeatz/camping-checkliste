import { NextRequest, NextResponse } from 'next/server'
import { getCloudflareContext } from '@opennextjs/cloudflare'
import { getDB, CloudflareEnv } from '@/lib/db/client'
import { getMitreisendeForVacation } from '@/lib/db/mitreisende'
import { getVacationIdFromPackingItem } from '@/lib/db/packing'
import { setMitreisenderAnzahl } from '@/lib/db/packing-mitreisende'
import { notifyPackingSyncChange } from '@/lib/packing-sync'
import { notifyIntegrationChange } from '@/lib/integration-events'
import { requireAuth } from '@/lib/api-auth'
import { canAccessVacation } from '@/lib/permissions'
import { logger } from '@/lib/logger'
import { legacyNull, parseJsonBody, serverError, zCount, zOptId } from '@/lib/api-handler'
import { z } from 'zod'

const setAnzahlSchema = z.object({
  packingItemId: zOptId.nullish().transform(legacyNull),
  mitreisenderId: zOptId.nullish().transform(legacyNull),
  anzahl: zCount.nullish().transform(legacyNull),
  transportId: zOptId.nullish(),
})

export async function PUT(request: NextRequest) {
  try {
    const auth = await requireAuth(request)
    if (auth instanceof NextResponse) return auth
    const env = process.env as unknown as CloudflareEnv
    const db = await getDB(env)

    const parsedBody = await parseJsonBody(request, setAnzahlSchema)
    if (parsedBody instanceof NextResponse) return parsedBody
    const body = parsedBody.data
    const { packingItemId, mitreisenderId, anzahl, transportId } = body

    if (!packingItemId || !mitreisenderId || anzahl === undefined || anzahl < 0) {
      return NextResponse.json(
        { success: false, error: 'packingItemId, mitreisenderId and anzahl (>= 0) are required' },
        { status: 400 }
      )
    }

    const vacationId = await getVacationIdFromPackingItem(db, packingItemId)
    if (vacationId) {
      const mitreisende = await getMitreisendeForVacation(db, vacationId)
      if (!canAccessVacation(auth.userContext, mitreisende.map(m => m.id))) {
        return NextResponse.json({ error: 'Keine Berechtigung' }, { status: 403 })
      }
    }

    const success = await setMitreisenderAnzahl(db, packingItemId, mitreisenderId, anzahl, transportId)

    if (!success) {
      return NextResponse.json(
        { success: false, error: 'Failed to set anzahl or mitreisender not found' },
        { status: 400 }
      )
    }

    if (vacationId) {
      const cfEnv = (await getCloudflareContext({ async: true })).env as unknown as CloudflareEnv
      await notifyPackingSyncChange(cfEnv, vacationId)
      await notifyIntegrationChange(cfEnv, vacationId)
    }

    return NextResponse.json({ success: true })
  } catch (error) {
    logger.error('Error setting mitreisender anzahl', error, { route: '/api/packing-items/set-mitreisender-anzahl' })
    return serverError(error, 'PUT /api/packing-items/set-mitreisender-anzahl')
  }
}
