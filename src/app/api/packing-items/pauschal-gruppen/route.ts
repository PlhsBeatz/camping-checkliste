import { NextResponse } from 'next/server'
import { getCloudflareContext } from '@opennextjs/cloudflare'
import type { CloudflareEnv } from '@/lib/db/client'
import {
  setPauschalGruppenAssignment,
  getVacationIdFromPackingItem,
  type SetPauschalGruppenInput,
} from '@/lib/db/packing'
import { notifyPackingSyncChange } from '@/lib/packing-sync'
import { notifyIntegrationChange } from '@/lib/integration-events'
import { canEditPauschalEntries } from '@/lib/permissions'
import { getVacationGruppeIds } from '@/lib/pauschal-gruppen'
import { legacyNull, withAuth, zIdList, zOptId, zPauschalGruppenModus, apiErrorResponse } from '@/lib/api-handler'
import { requireUrlaubZugriff } from '@/lib/vacation-access'
import { getMitreisendeForVacation } from '@/lib/db/mitreisende'
import { z } from 'zod'

const gruppenSchema = z.object({
  packingItemId: zOptId.nullish().transform(legacyNull),
  pauschalGruppenModus: zPauschalGruppenModus.nullish().transform(legacyNull),
  verantwortlicheGruppeId: zOptId.nullish(),
  gruppeIds: zIdList(100).nullish().transform(legacyNull),
})

export const PUT = withAuth(
  async ({ db, body, userContext, tenant }) => {
    if (!canEditPauschalEntries(userContext)) {
      return apiErrorResponse(403, 'forbidden', 'Das darfst du in diesem Team nicht.')
    }

    const { packingItemId, pauschalGruppenModus, verantwortlicheGruppeId, gruppeIds } = body
    if (!packingItemId || !pauschalGruppenModus) {
      return apiErrorResponse(400, 'validation', 'packingItemId and pauschalGruppenModus required')
    }

    const vacationId = await getVacationIdFromPackingItem(db, tenant.id, packingItemId)
    if (!vacationId) {
      return apiErrorResponse(404, 'not_found', 'Eintrag nicht gefunden')
    }

    // Zugriff prüfen und Mitreisende parallel laden – Namen gehen nur bei erlaubtem Zugriff raus
    const [, mitreisende] = await Promise.all([
      requireUrlaubZugriff(db, userContext, vacationId),
      getMitreisendeForVacation(db, tenant.id, vacationId),
    ])

    const vacationGruppeIds = getVacationGruppeIds(mitreisende)
    const input: SetPauschalGruppenInput = {
      pauschalGruppenModus,
      verantwortlicheGruppeId: verantwortlicheGruppeId ?? null,
      gruppeIds,
    }

    const success = await setPauschalGruppenAssignment(db, tenant.id, packingItemId, input, vacationGruppeIds)
    if (!success) {
      return apiErrorResponse(500, 'internal', 'Zuordnung fehlgeschlagen')
    }

    const cfEnv = (await getCloudflareContext({ async: true })).env as unknown as CloudflareEnv
    await notifyPackingSyncChange(cfEnv, tenant.id, vacationId)
    await notifyIntegrationChange(cfEnv, tenant.id, vacationId)

    return NextResponse.json({ success: true })
  },
  { route: 'PUT /api/packing-items/pauschal-gruppen', schema: gruppenSchema }
)
