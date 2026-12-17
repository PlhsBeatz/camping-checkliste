import { NextResponse } from 'next/server'
import { getCloudflareContext } from '@opennextjs/cloudflare'
import type { CloudflareEnv } from '@/lib/db/client'
import { getVacationIdFromPackingItem } from '@/lib/db/packing'
import {
  togglePackingItemForMitreisender,
  togglePackingItemVorgemerktForMitreisender,
} from '@/lib/db/packing-mitreisende'
import { notifyPackingSyncChange, type PackingSyncPatchOp } from '@/lib/packing-sync'
import { notifyIntegrationChange } from '@/lib/integration-events'
import { gepacktRequiresParentApproval } from '@/lib/permissions'
import { legacyNull, withAuth, zCount, zOptId } from '@/lib/api-handler'
import { requireUrlaubZugriff } from '@/lib/vacation-access'
import { getMitreisendeForVacation } from '@/lib/db/mitreisende'
import { z } from 'zod'

const toggleBatchSchema = z.object({
  packingItemId: zOptId.nullish().transform(legacyNull),
  updates: z
    .array(
      z.object({
        mitreisenderId: zOptId.nullish().transform(legacyNull),
        gepackt: z.boolean().nullish().transform(legacyNull),
        anzahl: zCount.nullish(),
      })
    )
    .max(200)
    .nullish()
    .transform(legacyNull),
})

const MAX_BATCH = 20

/**
 * Mehrere Mitreisende eines Packlisten-Eintrags in einem Request abhaken.
 * Ein Sync-Broadcast + ein Integrations-Update statt N× Full-Scan.
 */
export const PUT = withAuth(
  async ({ db, body, userContext, tenant }) => {
    const { packingItemId, updates } = body

    if (!packingItemId || !Array.isArray(updates) || updates.length === 0) {
      return NextResponse.json(
        { success: false, error: 'packingItemId and updates required' },
        { status: 400 }
      )
    }
    if (updates.length > MAX_BATCH) {
      return NextResponse.json(
        { success: false, error: `Maximal ${MAX_BATCH} Updates pro Anfrage` },
        { status: 400 }
      )
    }

    const vacationId = await getVacationIdFromPackingItem(db, tenant.id, packingItemId)
    let mitreisendeNames = new Map<string, string>()
    if (vacationId) {
      // Zugriff prüfen und Mitreisende parallel laden – Namen gehen nur bei erlaubtem Zugriff raus
      const [, mitreisende] = await Promise.all([
        requireUrlaubZugriff(db, userContext, vacationId),
        getMitreisendeForVacation(db, tenant.id, vacationId),
      ])
      mitreisendeNames = new Map(mitreisende.map((m) => [m.id, m.name]))
    }

    const useVorgemerkt = gepacktRequiresParentApproval(userContext)
    const patches: PackingSyncPatchOp[] = []
    let packedDelta = 0
    let failed = 0

    for (const u of updates) {
      if (!u.mitreisenderId || u.gepackt === undefined) {
        failed += 1
        continue
      }
      const ok = useVorgemerkt
        ? await togglePackingItemVorgemerktForMitreisender(
            db,
            tenant.id,
            packingItemId,
            u.mitreisenderId,
            u.gepackt
          )
        : await togglePackingItemForMitreisender(
            db,
            tenant.id,
            packingItemId,
            u.mitreisenderId,
            u.gepackt,
            u.anzahl
          )
      if (!ok) {
        failed += 1
        continue
      }
      if (useVorgemerkt) {
        patches.push({
          op: 'mitreisender-gepackt',
          id: packingItemId,
          mitreisenderId: u.mitreisenderId,
          gepackt: false,
          gepackt_vorgemerkt: u.gepackt,
          mitreisenderName: mitreisendeNames.get(u.mitreisenderId),
        })
      } else {
        patches.push({
          op: 'mitreisender-gepackt',
          id: packingItemId,
          mitreisenderId: u.mitreisenderId,
          gepackt: u.gepackt,
          mitreisenderName: mitreisendeNames.get(u.mitreisenderId),
        })
        packedDelta += u.gepackt ? 1 : -1
      }
    }

    if (vacationId && patches.length > 0) {
      const cfEnv = (await getCloudflareContext({ async: true })).env as unknown as CloudflareEnv
      await notifyPackingSyncChange(cfEnv, vacationId, {
        type: 'packing-patch',
        patches,
      })
      if (packedDelta !== 0) {
        await notifyIntegrationChange(cfEnv, tenant.id, vacationId, { packedDelta })
      }
    }

    return NextResponse.json({
      success: failed === 0,
      data: { updated: patches.length, failed, total: updates.length },
    })
  },
  { route: 'PUT /api/packing-items/toggle-mitreisender-batch', schema: toggleBatchSchema, gast: true }
)
