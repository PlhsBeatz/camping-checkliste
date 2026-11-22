import { NextRequest, NextResponse } from 'next/server'
import { getCloudflareContext } from '@opennextjs/cloudflare'
import { getDB, type CloudflareEnv } from '@/lib/db/client'
import { getMitreisendeForVacation } from '@/lib/db/mitreisende'
import { getVacationIdFromPackingItem } from '@/lib/db/packing'
import { restoreMitreisenderOnPackingItem } from '@/lib/db/packing-mitreisende'
import { notifyPackingSyncChange } from '@/lib/packing-sync'
import { notifyIntegrationChange } from '@/lib/integration-events'
import { requireAuth } from '@/lib/api-auth'
import { canAccessVacation } from '@/lib/permissions'
import { legacyNull, parseJsonBody, serverError, zCount, zOptId, zWeight } from '@/lib/api-handler'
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
    .nullish().transform(legacyNull),
})

export async function POST(request: NextRequest) {
  try {
    const auth = await requireAuth(request)
    if (auth instanceof NextResponse) return auth

    const env = process.env as unknown as CloudflareEnv
    const db = await getDB(env)
    const parsedBody = await parseJsonBody(request, restoreMitSchema)
    if (parsedBody instanceof NextResponse) return parsedBody
    const body = parsedBody.data

    const { packingItemId, mitreisender } = body
    const mitreisenderId = mitreisender?.mitreisender_id
    if (!packingItemId || !mitreisenderId) {
      return NextResponse.json(
        { error: 'packingItemId and mitreisender.mitreisender_id required' },
        { status: 400 }
      )
    }

    const vacationId = await getVacationIdFromPackingItem(db, packingItemId)
    if (!vacationId) {
      return NextResponse.json({ error: 'Packlisteneintrag nicht gefunden' }, { status: 404 })
    }

    const vacationMitreisende = await getMitreisendeForVacation(db, vacationId)
    if (!canAccessVacation(auth.userContext, vacationMitreisende.map((m) => m.id))) {
      return NextResponse.json({ error: 'Keine Berechtigung' }, { status: 403 })
    }

    const success = await restoreMitreisenderOnPackingItem(db, packingItemId, {
      ...mitreisender,
      mitreisender_id: mitreisenderId,
    })
    if (!success) {
      return NextResponse.json({ error: 'Wiederherstellen fehlgeschlagen' }, { status: 400 })
    }

    const cfEnv = (await getCloudflareContext({ async: true })).env as unknown as CloudflareEnv
    await notifyPackingSyncChange(cfEnv, vacationId)
    await notifyIntegrationChange(cfEnv, vacationId)

    return NextResponse.json({ success: true })
  } catch (error: unknown) {
    return serverError(error, 'POST /api/packing-items/restore-mitreisender')
  }
}
