import { NextResponse } from 'next/server'
import { getCloudflareContext } from '@opennextjs/cloudflare'
import type { CloudflareEnv } from '@/lib/db/client'
import { getMitreisenderStammdaten } from '@/lib/db/mitreisende'
import { getVacationIdFromPackingItem } from '@/lib/db/packing'
import {
  confirmVorgemerktPauschal,
  confirmVorgemerktForMitreisender,
} from '@/lib/db/packing-mitreisende'
import { getMitreisendeBerechtigungen } from '@/lib/db/users'
import { notifyPackingSyncChange } from '@/lib/packing-sync'
import { notifyIntegrationChange } from '@/lib/integration-events'
import { canPackForAll } from '@/lib/faehigkeiten'
import { canConfirmVorgemerktForChild } from '@/lib/permissions'
import { legacyNull, withAuth, zOptId } from '@/lib/api-handler'
import { requireUrlaubZugriff } from '@/lib/vacation-access'
import { z } from 'zod'

const confirmSchema = z.object({
  packingItemId: zOptId.default(''),
  mitreisenderId: zOptId.nullish().transform(legacyNull),
})

export const POST = withAuth(
  async ({ db, body, userContext, tenant }) => {
    const { packingItemId, mitreisenderId } = body

    if (!packingItemId) {
      return NextResponse.json(
        { success: false, error: 'packingItemId erforderlich' },
        { status: 400 }
      )
    }

    const vacationId = await getVacationIdFromPackingItem(db, tenant.id, packingItemId)
    if (vacationId) {
      await requireUrlaubZugriff(db, userContext, vacationId)
    }

    if (mitreisenderId) {
      const stamm = await getMitreisenderStammdaten(db, tenant.id, mitreisenderId)
      if (!stamm) {
        return NextResponse.json({ error: 'Mitreisender nicht gefunden' }, { status: 404 })
      }
      const childPerms = await getMitreisendeBerechtigungen(db, tenant.id, mitreisenderId)
      if (!canConfirmVorgemerktForChild(userContext, stamm, childPerms)) {
        return NextResponse.json({ error: 'Keine Berechtigung' }, { status: 403 })
      }
    } else if (!canPackForAll(userContext)) {
      return NextResponse.json({ error: 'Keine Berechtigung' }, { status: 403 })
    }

    const success = mitreisenderId
      ? await confirmVorgemerktForMitreisender(db, tenant.id, packingItemId, mitreisenderId)
      : await confirmVorgemerktPauschal(db, tenant.id, packingItemId)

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
        await notifyPackingSyncChange(cfEnv, tenant.id, vacationId, {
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
        await notifyPackingSyncChange(cfEnv, tenant.id, vacationId, {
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
      await notifyIntegrationChange(cfEnv, tenant.id, vacationId, { packedDelta: 1 })
    }

    return NextResponse.json({ success: true })
  },
  { route: 'POST /api/packing-items/confirm-vorgemerkt', schema: confirmSchema }
)
