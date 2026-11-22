import { NextRequest, NextResponse } from 'next/server'
import { getCloudflareContext } from '@opennextjs/cloudflare'
import { getDB, CloudflareEnv } from '@/lib/db/client'
import { getMitreisendeForVacation } from '@/lib/db/mitreisende'
import { getVacationIdFromPackingItem } from '@/lib/db/packing'
import {
  togglePackingItemForMitreisender,
  togglePackingItemVorgemerktForMitreisender,
} from '@/lib/db/packing-mitreisende'
import { notifyPackingSyncChange } from '@/lib/packing-sync'
import { notifyIntegrationChange } from '@/lib/integration-events'
import { requireAuth } from '@/lib/api-auth'
import { canAccessVacation, gepacktRequiresParentApproval } from '@/lib/permissions'
import { logger } from '@/lib/logger'
import { legacyNull, parseJsonBody, serverError, zCount, zOptId } from '@/lib/api-handler'
import { z } from 'zod'

const toggleMitSchema = z.object({
  packingItemId: zOptId.nullish().transform(legacyNull),
  mitreisenderId: zOptId.nullish().transform(legacyNull),
  gepackt: z.boolean().nullish().transform(legacyNull),
  /** Optionale Pro-Person-Anzahl beim Anlegen einer neuen Zuordnung. */
  anzahl: zCount.nullish(),
})

export async function PUT(request: NextRequest) {
  try {
    const auth = await requireAuth(request)
    if (auth instanceof NextResponse) return auth
    const env = process.env as unknown as CloudflareEnv
    const db = await getDB(env)

    const parsedBody = await parseJsonBody(request, toggleMitSchema)
    if (parsedBody instanceof NextResponse) return parsedBody
    const body = parsedBody.data
    const { packingItemId, mitreisenderId, gepackt, anzahl } = body

    if (!packingItemId || !mitreisenderId || gepackt === undefined) {
      return NextResponse.json(
        { success: false, error: 'Missing required fields' },
        { status: 400 }
      )
    }

    const vacationId = await getVacationIdFromPackingItem(db, packingItemId)
    let mitreisenderName: string | undefined
    if (vacationId) {
      const mitreisende = await getMitreisendeForVacation(db, vacationId)
      if (!canAccessVacation(auth.userContext, mitreisende.map((m) => m.id))) {
        return NextResponse.json({ error: 'Keine Berechtigung' }, { status: 403 })
      }
      mitreisenderName = mitreisende.find((m) => m.id === mitreisenderId)?.name
    }

    const useVorgemerkt = gepacktRequiresParentApproval(auth.userContext)
    const success = useVorgemerkt
      ? await togglePackingItemVorgemerktForMitreisender(db, packingItemId, mitreisenderId, gepackt)
      : await togglePackingItemForMitreisender(db, packingItemId, mitreisenderId, gepackt, anzahl)

    if (!success) {
      return NextResponse.json(
        { success: false, error: 'Failed to update status' },
        { status: 500 }
      )
    }

    if (vacationId) {
      const cfEnv = (await getCloudflareContext({ async: true })).env as unknown as CloudflareEnv
      await notifyPackingSyncChange(cfEnv, vacationId, {
        type: 'packing-patch',
        patches: [
          useVorgemerkt
            ? {
                op: 'mitreisender-gepackt',
                id: packingItemId,
                mitreisenderId,
                gepackt: false,
                gepackt_vorgemerkt: gepackt,
                mitreisenderName,
              }
            : {
                op: 'mitreisender-gepackt',
                id: packingItemId,
                mitreisenderId,
                gepackt,
                mitreisenderName,
              },
        ],
      })
      // Vorgemerkt ändert den Integrations-Fortschritt nicht
      if (!useVorgemerkt) {
        await notifyIntegrationChange(cfEnv, vacationId, {
          packedDelta: gepackt ? 1 : -1,
        })
      }
    }

    return NextResponse.json({ success: true })
  } catch (error) {
    logger.error('Error toggling mitreisender status', error, { route: '/api/packing-items/toggle-mitreisender' })
    return serverError(error, 'PUT /api/packing-items/toggle-mitreisender')
  }
}
