import { NextRequest, NextResponse } from 'next/server'
import { getCloudflareContext } from '@opennextjs/cloudflare'
import { getDB, type CloudflareEnv } from '@/lib/db/client'
import { getMitreisendeForVacation } from '@/lib/db/mitreisende'
import { getPacklisteId } from '@/lib/db/packing'
import { restorePackingItemFromSnapshot } from '@/lib/db/packing-mitreisende'
import type { PackingItem } from '@/lib/db/types'
import { notifyPackingSyncChange } from '@/lib/packing-sync'
import { notifyIntegrationChange } from '@/lib/integration-events'
import { requireAuth } from '@/lib/api-auth'
import { canAccessVacation } from '@/lib/permissions'
import { legacyNull, parseJsonBody, serverError, zCount, zId, zOptId } from '@/lib/api-handler'
import { z } from 'zod'

const restoreSchema = z.object({
  vacationId: zOptId.nullish().transform(legacyNull),
  // Snapshot eines zuvor gelöschten Eintrags (vom eigenen Client) – Kernfelder geprüft, Rest durchgereicht
  item: z
    .looseObject({ id: zId, anzahl: zCount })
    .transform((v) => v as Partial<PackingItem> & { id: string; anzahl: number })
    .nullish().transform(legacyNull),
})

export async function POST(request: NextRequest) {
  try {
    const auth = await requireAuth(request)
    if (auth instanceof NextResponse) return auth

    const env = process.env as unknown as CloudflareEnv
    const db = await getDB(env)
    const parsedBody = await parseJsonBody(request, restoreSchema)
    if (parsedBody instanceof NextResponse) return parsedBody
    const body = parsedBody.data

    const { vacationId, item } = body
    if (!vacationId || !item?.id) {
      return NextResponse.json({ error: 'vacationId and item.id required' }, { status: 400 })
    }

    const vacationMitreisende = await getMitreisendeForVacation(db, vacationId)
    if (!canAccessVacation(auth.userContext, vacationMitreisende.map((m) => m.id))) {
      return NextResponse.json({ error: 'Keine Berechtigung' }, { status: 403 })
    }

    const packlisteId = await getPacklisteId(db, vacationId)
    if (!packlisteId) {
      return NextResponse.json({ error: 'Packliste not found' }, { status: 404 })
    }

    const success = await restorePackingItemFromSnapshot(db, packlisteId, item)
    if (!success) {
      return NextResponse.json({ error: 'Wiederherstellen fehlgeschlagen' }, { status: 400 })
    }

    const cfEnv = (await getCloudflareContext({ async: true })).env as unknown as CloudflareEnv
    await notifyPackingSyncChange(cfEnv, vacationId)
    await notifyIntegrationChange(cfEnv, vacationId)

    return NextResponse.json({ success: true, data: { id: item.id } })
  } catch (error: unknown) {
    return serverError(error, 'POST /api/packing-items/restore')
  }
}
