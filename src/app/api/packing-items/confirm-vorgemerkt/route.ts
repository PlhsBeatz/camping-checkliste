import { NextRequest, NextResponse } from 'next/server'
import { getCloudflareContext } from '@opennextjs/cloudflare'
import { getDB, CloudflareEnv } from '@/lib/db/client'
import { getMitreisendeForVacation, getMitreisenderStammdaten } from '@/lib/db/mitreisende'
import { getVacationIdFromPackingItem } from '@/lib/db/packing'
import {
  confirmVorgemerktPauschal,
  confirmVorgemerktForMitreisender,
} from '@/lib/db/packing-mitreisende'
import { getMitreisendeBerechtigungen } from '@/lib/db/users'
import { notifyPackingSyncChange } from '@/lib/packing-sync'
import { notifyIntegrationChange } from '@/lib/integration-events'
import { requireAuth } from '@/lib/api-auth'
import { isAdminRole } from '@/lib/auth'
import { canAccessVacation, canConfirmVorgemerktForChild } from '@/lib/permissions'
import { logger } from '@/lib/logger'
import { legacyNull, parseJsonBody, serverError, zOptId } from '@/lib/api-handler'
import { z } from 'zod'

const confirmSchema = z.object({ packingItemId: zOptId.default(''), mitreisenderId: zOptId.nullish().transform(legacyNull) })

export async function POST(request: NextRequest) {
  try {
    const auth = await requireAuth(request)
    if (auth instanceof NextResponse) return auth

    const env = process.env as unknown as CloudflareEnv
    const db = await getDB(env)
    const parsedBody = await parseJsonBody(request, confirmSchema)
    if (parsedBody instanceof NextResponse) return parsedBody
    const body = parsedBody.data
    const { packingItemId, mitreisenderId } = body

    if (!packingItemId) {
      return NextResponse.json(
        { success: false, error: 'packingItemId erforderlich' },
        { status: 400 }
      )
    }

    const vacationId = await getVacationIdFromPackingItem(db, packingItemId)
    if (vacationId) {
      const mitreisende = await getMitreisendeForVacation(db, vacationId)
      if (!canAccessVacation(auth.userContext, mitreisende.map((m) => m.id))) {
        return NextResponse.json({ error: 'Keine Berechtigung' }, { status: 403 })
      }
    }

    if (mitreisenderId) {
      const stamm = await getMitreisenderStammdaten(db, mitreisenderId)
      if (!stamm) {
        return NextResponse.json({ error: 'Mitreisender nicht gefunden' }, { status: 404 })
      }
      const childPerms = await getMitreisendeBerechtigungen(db, mitreisenderId)
      if (!canConfirmVorgemerktForChild(auth.userContext, stamm, childPerms)) {
        return NextResponse.json({ error: 'Keine Berechtigung' }, { status: 403 })
      }
    } else if (!isAdminRole(auth.userContext.role)) {
      return NextResponse.json({ error: 'Keine Berechtigung' }, { status: 403 })
    }

    let success: boolean
    if (mitreisenderId) {
      success = await confirmVorgemerktForMitreisender(db, packingItemId, mitreisenderId)
    } else {
      success = await confirmVorgemerktPauschal(db, packingItemId)
    }

    if (!success) {
      return NextResponse.json(
        { success: false, error: 'Keine vorgemerkten Einträge gefunden' },
        { status: 400 }
      )
    }

    if (vacationId) {
      const cfEnv = (await getCloudflareContext({ async: true })).env as unknown as CloudflareEnv
      // Bestätigung: Vorgemerkt → echt gepackt (Fortschritt +1)
      if (mitreisenderId) {
        await notifyPackingSyncChange(cfEnv, vacationId, {
          type: 'packing-patch',
          patches: [
            {
              op: 'mitreisender-gepackt',
              id: packingItemId,
              mitreisenderId,
              gepackt: true,
              gepackt_vorgemerkt: false,
            },
          ],
        })
      } else {
        await notifyPackingSyncChange(cfEnv, vacationId, {
          type: 'packing-patch',
          patches: [
            {
              op: 'item-gepackt',
              id: packingItemId,
              gepackt: true,
              gepackt_vorgemerkt: false,
              gepackt_vorgemerkt_durch: null,
            },
          ],
        })
      }
      await notifyIntegrationChange(cfEnv, vacationId, { packedDelta: 1 })
    }

    return NextResponse.json({ success: true })
  } catch (error) {
    logger.error('Error confirming vorgemerkt', error, { route: '/api/packing-items/confirm-vorgemerkt' })
    return serverError(error, 'POST /api/packing-items/confirm-vorgemerkt')
  }
}
