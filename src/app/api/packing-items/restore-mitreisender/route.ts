import { NextResponse } from 'next/server'
import { getCloudflareContext } from '@opennextjs/cloudflare'
import type { CloudflareEnv } from '@/lib/db/client'
import { getVacationIdFromPackingItem } from '@/lib/db/packing'
import { restoreMitreisenderOnPackingItem } from '@/lib/db/packing-mitreisende'
import { notifyPackingSyncChange } from '@/lib/packing-sync'
import { notifyIntegrationChange } from '@/lib/integration-events'
import { legacyNull, withAuth, zCount, zOptId, zWeight } from '@/lib/api-handler'
import { requireUrlaubZugriff } from '@/lib/vacation-access'
import { z } from 'zod'

const restoreMitSchema = z.object({
  packingItemId: zOptId.nullish().transform(legacyNull),
  mitreisender: z
    .object({
      mitreisender_id: zOptId.nullish().transform(legacyNull),
      gepackt: z.boolean().nullish().transform(legacyNull),
      gepackt_vorgemerkt: z.boolean().nullish().transform(legacyNull),
      anzahl: zCount.nullish(),
      transport_id: zOptId.nullish(),
      einzelgewicht_override: zWeight.nullish(),
    })
    .nullish()
    .transform(legacyNull),
})

export const POST = withAuth(
  async ({ db, body, userContext, tenant }) => {
    const { packingItemId, mitreisender } = body
    const mitreisenderId = mitreisender?.mitreisender_id
    if (!packingItemId || !mitreisenderId) {
      return NextResponse.json(
        { error: 'packingItemId and mitreisender.mitreisender_id required' },
        { status: 400 }
      )
    }

    const vacationId = await getVacationIdFromPackingItem(db, tenant.id, packingItemId)
    if (!vacationId) {
      return NextResponse.json({ error: 'Packlisteneintrag nicht gefunden' }, { status: 404 })
    }

    await requireUrlaubZugriff(db, userContext, vacationId)

    const success = await restoreMitreisenderOnPackingItem(db, tenant.id, packingItemId, {
      ...mitreisender,
      mitreisender_id: mitreisenderId,
    })
    if (!success) {
      return NextResponse.json({ error: 'Wiederherstellen fehlgeschlagen' }, { status: 400 })
    }

    const cfEnv = (await getCloudflareContext({ async: true })).env as unknown as CloudflareEnv
    await notifyPackingSyncChange(cfEnv, vacationId)
    await notifyIntegrationChange(cfEnv, tenant.id, vacationId)

    return NextResponse.json({ success: true })
  },
  { route: 'POST /api/packing-items/restore-mitreisender', schema: restoreMitSchema, gast: true }
)
