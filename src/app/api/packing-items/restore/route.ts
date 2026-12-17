import { NextResponse } from 'next/server'
import { getCloudflareContext } from '@opennextjs/cloudflare'
import type { CloudflareEnv } from '@/lib/db/client'
import { getPacklisteId } from '@/lib/db/packing'
import { restorePackingItemFromSnapshot } from '@/lib/db/packing-mitreisende'
import type { PackingItem } from '@/lib/db/types'
import { notifyPackingSyncChange } from '@/lib/packing-sync'
import { notifyIntegrationChange } from '@/lib/integration-events'
import { legacyNull, withAuth, zCount, zId, zOptId } from '@/lib/api-handler'
import { requireUrlaubZugriff } from '@/lib/vacation-access'
import { z } from 'zod'

const restoreSchema = z.object({
  vacationId: zOptId.nullish().transform(legacyNull),
  // Snapshot eines zuvor gelöschten Eintrags (vom eigenen Client) – Kernfelder geprüft, Rest durchgereicht
  item: z
    .looseObject({ id: zId, anzahl: zCount })
    .transform((v) => v as Partial<PackingItem> & { id: string; anzahl: number })
    .nullish()
    .transform(legacyNull),
})

export const POST = withAuth(
  async ({ db, body, userContext, tenant }) => {
    const { vacationId, item } = body
    if (!vacationId || !item?.id) {
      return NextResponse.json({ error: 'vacationId and item.id required' }, { status: 400 })
    }

    await requireUrlaubZugriff(db, userContext, vacationId)

    const packlisteId = await getPacklisteId(db, tenant.id, vacationId)
    if (!packlisteId) {
      return NextResponse.json({ error: 'Packliste not found' }, { status: 404 })
    }

    const success = await restorePackingItemFromSnapshot(db, tenant.id, packlisteId, item)
    if (!success) {
      return NextResponse.json({ error: 'Wiederherstellen fehlgeschlagen' }, { status: 400 })
    }

    const cfEnv = (await getCloudflareContext({ async: true })).env as unknown as CloudflareEnv
    await notifyPackingSyncChange(cfEnv, vacationId)
    await notifyIntegrationChange(cfEnv, tenant.id, vacationId)

    return NextResponse.json({ success: true, data: { id: item.id } })
  },
  { route: 'POST /api/packing-items/restore', schema: restoreSchema, gast: true }
)
