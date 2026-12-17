import { NextResponse } from 'next/server'
import { getCloudflareContext } from '@opennextjs/cloudflare'
import type { CloudflareEnv } from '@/lib/db/client'
import {
  setPauschalGruppenAssignment,
  getVacationIdsFromPackingItems,
  type SetPauschalGruppenInput,
} from '@/lib/db/packing'
import { notifyPackingSyncChange } from '@/lib/packing-sync'
import { notifyIntegrationChange } from '@/lib/integration-events'
import { canEditPauschalEntries } from '@/lib/permissions'
import { getVacationGruppeIds } from '@/lib/pauschal-gruppen'
import { legacyNull, withAuth, zIdList, zOptId, zPauschalGruppenModus } from '@/lib/api-handler'
import { requireUrlaubZugriff } from '@/lib/vacation-access'
import { getMitreisendeForVacation } from '@/lib/db/mitreisende'
import { z } from 'zod'

const assignSchema = z.object({
  vacationId: zOptId.nullish().transform(legacyNull),
  assignments: z
    .array(
      z.object({
        packingItemId: zOptId.nullish().transform(legacyNull),
        pauschalGruppenModus: zPauschalGruppenModus.nullish().transform(legacyNull),
        verantwortlicheGruppeId: zOptId.nullish(),
        gruppeIds: zIdList(100).nullish().transform(legacyNull),
      })
    )
    .max(2000)
    .nullish()
    .transform(legacyNull),
})

const MAX_BATCH_SIZE = 40

export const POST = withAuth(
  async ({ db, body, userContext, tenant }) => {
    if (!canEditPauschalEntries(userContext)) {
      return NextResponse.json({ error: 'Keine Berechtigung' }, { status: 403 })
    }

    const { vacationId, assignments } = body
    if (!vacationId || !Array.isArray(assignments) || assignments.length === 0) {
      return NextResponse.json({ error: 'vacationId and assignments required' }, { status: 400 })
    }
    if (assignments.length > MAX_BATCH_SIZE) {
      return NextResponse.json(
        { error: `Maximal ${MAX_BATCH_SIZE} Zuordnungen pro Anfrage` },
        { status: 400 }
      )
    }

    // Zugriff prüfen und Mitreisende parallel laden – Namen gehen nur bei erlaubtem Zugriff raus
    const [, mitreisende] = await Promise.all([
      requireUrlaubZugriff(db, userContext, vacationId),
      getMitreisendeForVacation(db, tenant.id, vacationId),
    ])

    const packingItemIds = assignments
      .map((a) => a.packingItemId)
      .filter((id): id is string => typeof id === 'string' && id.length > 0)
    const vacationById = await getVacationIdsFromPackingItems(db, tenant.id, packingItemIds)

    const vacationGruppeIds = getVacationGruppeIds(mitreisende)
    let updated = 0
    let failed = 0

    for (const row of assignments) {
      const { packingItemId, pauschalGruppenModus, verantwortlicheGruppeId, gruppeIds } = row
      if (!packingItemId || !pauschalGruppenModus) {
        failed += 1
        continue
      }
      if (vacationById.get(packingItemId) !== vacationId) {
        failed += 1
        continue
      }
      const input: SetPauschalGruppenInput = {
        pauschalGruppenModus,
        verantwortlicheGruppeId: verantwortlicheGruppeId ?? null,
        gruppeIds,
      }
      const success = await setPauschalGruppenAssignment(
        db,
        tenant.id,
        packingItemId,
        input,
        vacationGruppeIds
      )
      if (success) updated += 1
      else failed += 1
    }

    if (updated > 0) {
      const cfEnv = (await getCloudflareContext({ async: true })).env as unknown as CloudflareEnv
      await notifyPackingSyncChange(cfEnv, vacationId)
      await notifyIntegrationChange(cfEnv, tenant.id, vacationId)
    }

    return NextResponse.json({
      success: failed === 0,
      data: { updated, failed, total: assignments.length },
    })
  },
  { route: 'POST /api/packing-items/pauschal-gruppen/batch', schema: assignSchema, gast: true }
)
