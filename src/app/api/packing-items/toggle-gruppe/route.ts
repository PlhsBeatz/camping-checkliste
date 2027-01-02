import { NextResponse } from 'next/server'
import { getCloudflareContext } from '@opennextjs/cloudflare'
import type { CloudflareEnv } from '@/lib/db/client'
import {
  togglePackingItemForGruppe,
  togglePackingItemVorgemerktForGruppe,
  getVacationIdFromPackingItem,
} from '@/lib/db/packing'
import { notifyPackingSyncChange } from '@/lib/packing-sync'
import { notifyIntegrationChange } from '@/lib/integration-events'
import { canEditPauschalEntries, gepacktRequiresParentApproval } from '@/lib/permissions'
import { canPackForAll } from '@/lib/faehigkeiten'
import { canToggleGruppeCheckbox } from '@/lib/pauschal-gruppen'
import { legacyNull, withAuth, zOptId, apiErrorResponse } from '@/lib/api-handler'
import { requireUrlaubZugriff } from '@/lib/vacation-access'
import { z } from 'zod'

const toggleGruppeSchema = z.object({
  packingItemId: zOptId.nullish().transform(legacyNull),
  gruppeId: zOptId.nullish().transform(legacyNull),
  gepackt: z.boolean().nullish().transform(legacyNull),
})

export const PUT = withAuth(
  async ({ db, body, userContext, tenant }) => {
    if (!canEditPauschalEntries(userContext)) {
      return apiErrorResponse(403, 'forbidden', 'Das darfst du in diesem Team nicht.')
    }

    const { packingItemId, gruppeId, gepackt } = body
    if (!packingItemId || !gruppeId || gepackt === undefined) {
      return apiErrorResponse(400, 'validation', 'Missing required fields')
    }

    const vacationId = await getVacationIdFromPackingItem(db, tenant.id, packingItemId)
    if (vacationId) {
      await requireUrlaubZugriff(db, userContext, vacationId)
    }

    if (!canToggleGruppeCheckbox(gruppeId, userContext.gruppeId, canPackForAll(userContext))) {
      return apiErrorResponse(403, 'forbidden', 'Keine Berechtigung für diesen Haushalt')
    }

    const useVorgemerkt = gepacktRequiresParentApproval(userContext)
    const success = useVorgemerkt
      ? await togglePackingItemVorgemerktForGruppe(
          db,
          tenant.id,
          packingItemId,
          gruppeId,
          gepackt,
          userContext.mitreisenderId
        )
      : await togglePackingItemForGruppe(db, tenant.id, packingItemId, gruppeId, gepackt)

    if (!success) {
      return apiErrorResponse(500, 'internal', 'Failed to update status')
    }

    if (vacationId) {
      const cfEnv = (await getCloudflareContext({ async: true })).env as unknown as CloudflareEnv
      await notifyPackingSyncChange(cfEnv, tenant.id, vacationId, {
        type: 'packing-patch',
        patches: [
          useVorgemerkt
            ? {
                op: 'gruppe-gepackt',
                id: packingItemId,
                gruppeId,
                gepackt: false,
                gepackt_vorgemerkt: gepackt,
                gepackt_vorgemerkt_durch: gepackt ? (userContext.mitreisenderId ?? null) : null,
              }
            : {
                op: 'gruppe-gepackt',
                id: packingItemId,
                gruppeId,
                gepackt,
              },
        ],
      })
      if (!useVorgemerkt) {
        await notifyIntegrationChange(cfEnv, tenant.id, vacationId, {
          packedDelta: gepackt ? 1 : -1,
        })
      }
    }

    return NextResponse.json({ success: true })
  },
  { route: 'PUT /api/packing-items/toggle-gruppe', schema: toggleGruppeSchema }
)
