import { NextResponse } from 'next/server'
import { getCloudflareContext } from '@opennextjs/cloudflare'
import type { CloudflareEnv } from '@/lib/db/client'
import { addPackingItemsBatch, getPacklisteId } from '@/lib/db/packing'
import { notifyPackingSyncChange } from '@/lib/packing-sync'
import { notifyIntegrationChange } from '@/lib/integration-events'
import {
  legacyNull,
  withAuth,
  zCount,
  zId,
  zOptId,
  zPauschalGruppenModus,
  zText, apiErrorResponse } from '@/lib/api-handler'
import { requireUrlaubZugriff } from '@/lib/vacation-access'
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
        mitreisende: z
          .array(z.union([zId, z.object({ id: zId, anzahl: zCount.nullish() })]))
          .max(200)
          .nullish()
          .transform(legacyNull),
        pauschalGruppenModus: zPauschalGruppenModus.nullish().transform(legacyNull),
      })
    )
    .max(1000)
    .nullish()
    .transform(legacyNull),
})

/** Batch: mehrere Packlisten-Einträge in einem Request – D1 batch statt N Einzel-INSERTs */
export const POST = withAuth(
  async ({ db, body, userContext, tenant }) => {
    const { vacationId, items } = body

    if (!vacationId || !items || !Array.isArray(items) || items.length === 0) {
      return apiErrorResponse(400, 'validation', 'vacationId and non-empty items array required')
    }

    await requireUrlaubZugriff(db, userContext, vacationId)

    const packlisteId = await getPacklisteId(db, tenant.id, vacationId)
    if (!packlisteId) {
      return apiErrorResponse(404, 'not_found', 'Packliste not found')
    }

    const results = await addPackingItemsBatch(db, tenant.id, packlisteId, items)

    const cfEnv = (await getCloudflareContext({ async: true })).env as unknown as CloudflareEnv
    await notifyPackingSyncChange(cfEnv, tenant.id, vacationId)
    await notifyIntegrationChange(cfEnv, tenant.id, vacationId)

    const successCount = results.filter((r) => r.success).length
    return NextResponse.json({
      success: true,
      data: { added: successCount, total: items.length, results },
    })
  },
  { route: 'POST /api/packing-items/batch', schema: batchSchema }
)
