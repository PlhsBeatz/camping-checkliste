import { NextResponse } from 'next/server'
import { getCloudflareContext } from '@opennextjs/cloudflare'
import type { CloudflareEnv } from '@/lib/db/client'
import { getVacationIdFromPackingItem } from '@/lib/db/packing'
import {
  togglePackingItemForMitreisender,
  togglePackingItemVorgemerktForMitreisender,
} from '@/lib/db/packing-mitreisende'
import { notifyPackingSyncChange } from '@/lib/packing-sync'
import { notifyIntegrationChange } from '@/lib/integration-events'
import { gepacktRequiresParentApproval } from '@/lib/permissions'
import { legacyNull, withAuth, zCount, zOptId } from '@/lib/api-handler'
import { requireUrlaubZugriff } from '@/lib/vacation-access'
import { getMitreisendeForVacation } from '@/lib/db/mitreisende'
import { z } from 'zod'

const toggleMitSchema = z.object({
  packingItemId: zOptId.nullish().transform(legacyNull),
  mitreisenderId: zOptId.nullish().transform(legacyNull),
  gepackt: z.boolean().nullish().transform(legacyNull),
  /** Optionale Pro-Person-Anzahl beim Anlegen einer neuen Zuordnung. */
  anzahl: zCount.nullish(),
})

export const PUT = withAuth(
  async ({ db, body, userContext, tenant }) => {
    const { packingItemId, mitreisenderId, gepackt, anzahl } = body

    if (!packingItemId || !mitreisenderId || gepackt === undefined) {
      return NextResponse.json(
        { success: false, error: 'Missing required fields' },
        { status: 400 }
      )
    }

    const vacationId = await getVacationIdFromPackingItem(db, tenant.id, packingItemId)
    let mitreisenderName: string | undefined
    if (vacationId) {
      // Zugriff prüfen und Mitreisende parallel laden – Namen gehen nur bei erlaubtem Zugriff raus
      const [, mitreisende] = await Promise.all([
        requireUrlaubZugriff(db, userContext, vacationId),
        getMitreisendeForVacation(db, tenant.id, vacationId),
      ])
      mitreisenderName = mitreisende.find((m) => m.id === mitreisenderId)?.name
    }

    const useVorgemerkt = gepacktRequiresParentApproval(userContext)
    const success = useVorgemerkt
      ? await togglePackingItemVorgemerktForMitreisender(db, tenant.id, packingItemId, mitreisenderId, gepackt)
      : await togglePackingItemForMitreisender(db, tenant.id, packingItemId, mitreisenderId, gepackt, anzahl)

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
        await notifyIntegrationChange(cfEnv, tenant.id, vacationId, {
          packedDelta: gepackt ? 1 : -1,
        })
      }
    }

    return NextResponse.json({ success: true })
  },
  { route: 'PUT /api/packing-items/toggle-mitreisender', schema: toggleMitSchema, gast: true }
)
