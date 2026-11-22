import { NextRequest, NextResponse } from 'next/server'
import { getCloudflareContext } from '@opennextjs/cloudflare'
import { getDB, CloudflareEnv } from '@/lib/db/client'
import { getMitreisendeForVacation } from '@/lib/db/mitreisende'
import { addPackingItemsBatch, getPacklisteId } from '@/lib/db/packing'
import { notifyPackingSyncChange } from '@/lib/packing-sync'
import { notifyIntegrationChange } from '@/lib/integration-events'
import { requireAuth } from '@/lib/api-auth'
import { canAccessVacation } from '@/lib/permissions'
import { legacyNull, parseJsonBody, serverError, zCount, zId, zOptId, zPauschalGruppenModus, zText } from '@/lib/api-handler'
import { z } from 'zod'

const batchSchema = z.object({
  vacationId: zOptId.nullish().transform(legacyNull),
  items: z
    .array(
      z.object({
        gegenstandId: zId,
        anzahl: zCount.nullish().transform(legacyNull),
        bemerkung: zText(2000).nullish(),
        transportId: zOptId.nullish(),
        mitreisende: z.array(z.union([zId, z.object({ id: zId, anzahl: zCount.nullish() })])).max(200).nullish().transform(legacyNull),
        pauschalGruppenModus: zPauschalGruppenModus.nullish().transform(legacyNull),
      })
    )
    .max(1000)
    .nullish().transform(legacyNull),
})

/** Batch: mehrere Packlisten-Einträge in einem Request – D1 batch statt N Einzel-INSERTs */
export async function POST(request: NextRequest) {
  try {
    const auth = await requireAuth(request)
    if (auth instanceof NextResponse) return auth
    const env = process.env as unknown as CloudflareEnv
    const db = await getDB(env)
    const parsedBody = await parseJsonBody(request, batchSchema)
    if (parsedBody instanceof NextResponse) return parsedBody
    const body = parsedBody.data
    const { vacationId, items } = body

    if (!vacationId || !items || !Array.isArray(items) || items.length === 0) {
      return NextResponse.json(
        { error: 'vacationId and non-empty items array required' },
        { status: 400 }
      )
    }

    const mitreisende = await getMitreisendeForVacation(db, vacationId)
    if (!canAccessVacation(auth.userContext, mitreisende.map((m) => m.id))) {
      return NextResponse.json({ error: 'Keine Berechtigung' }, { status: 403 })
    }

    const packlisteId = await getPacklisteId(db, vacationId)
    if (!packlisteId) {
      return NextResponse.json({ error: 'Packliste not found' }, { status: 404 })
    }

    const results = await addPackingItemsBatch(db, packlisteId, items)

    const cfEnv = (await getCloudflareContext({ async: true })).env as unknown as CloudflareEnv
    await notifyPackingSyncChange(cfEnv, vacationId)
    await notifyIntegrationChange(cfEnv, vacationId)

    const successCount = results.filter((r) => r.success).length
    return NextResponse.json({
      success: true,
      data: { added: successCount, total: items.length, results },
    })
  } catch (error: unknown) {
    return serverError(error, 'POST /api/packing-items/batch')
  }
}
