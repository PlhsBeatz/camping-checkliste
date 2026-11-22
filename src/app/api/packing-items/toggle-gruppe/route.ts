import { NextRequest, NextResponse } from 'next/server'
import { getCloudflareContext } from '@opennextjs/cloudflare'
import { getDB, CloudflareEnv } from '@/lib/db/client'
import { getMitreisendeForVacation } from '@/lib/db/mitreisende'
import {
  togglePackingItemForGruppe,
  togglePackingItemVorgemerktForGruppe,
  getVacationIdFromPackingItem,
} from '@/lib/db/packing'
import { notifyPackingSyncChange } from '@/lib/packing-sync'
import { notifyIntegrationChange } from '@/lib/integration-events'
import { requireAuth } from '@/lib/api-auth'
import { canAccessVacation, canEditPauschalEntries, gepacktRequiresParentApproval } from '@/lib/permissions'
import { isAdminRole } from '@/lib/user-roles'
import { canToggleGruppeCheckbox } from '@/lib/pauschal-gruppen'
import { logger } from '@/lib/logger'
import { legacyNull, parseJsonBody, serverError, zOptId } from '@/lib/api-handler'
import { z } from 'zod'

const toggleGruppeSchema = z.object({
  packingItemId: zOptId.nullish().transform(legacyNull),
  gruppeId: zOptId.nullish().transform(legacyNull),
  gepackt: z.boolean().nullish().transform(legacyNull),
})

export async function PUT(request: NextRequest) {
  try {
    const auth = await requireAuth(request)
    if (auth instanceof NextResponse) return auth
    if (!canEditPauschalEntries(auth.userContext)) {
      return NextResponse.json({ error: 'Keine Berechtigung' }, { status: 403 })
    }

    const env = process.env as unknown as CloudflareEnv
    const db = await getDB(env)
    const parsedBody = await parseJsonBody(request, toggleGruppeSchema)
    if (parsedBody instanceof NextResponse) return parsedBody
    const body = parsedBody.data
    const { packingItemId, gruppeId, gepackt } = body

    if (!packingItemId || !gruppeId || gepackt === undefined) {
      return NextResponse.json({ error: 'Missing required fields' }, { status: 400 })
    }

    const vacationId = await getVacationIdFromPackingItem(db, packingItemId)
    if (vacationId) {
      const mitreisende = await getMitreisendeForVacation(db, vacationId)
      if (!canAccessVacation(auth.userContext, mitreisende.map((m) => m.id))) {
        return NextResponse.json({ error: 'Keine Berechtigung' }, { status: 403 })
      }
    }

    const isAdmin = isAdminRole(auth.userContext.role)
    if (!canToggleGruppeCheckbox(gruppeId, auth.userContext.gruppeId, isAdmin)) {
      return NextResponse.json({ error: 'Keine Berechtigung für diesen Haushalt' }, { status: 403 })
    }

    const useVorgemerkt = gepacktRequiresParentApproval(auth.userContext)
    const success = useVorgemerkt
      ? await togglePackingItemVorgemerktForGruppe(
          db,
          packingItemId,
          gruppeId,
          gepackt,
          auth.userContext.mitreisenderId
        )
      : await togglePackingItemForGruppe(db, packingItemId, gruppeId, gepackt)

    if (!success) {
      return NextResponse.json({ error: 'Failed to update status' }, { status: 500 })
    }

    if (vacationId) {
      const cfEnv = (await getCloudflareContext({ async: true })).env as unknown as CloudflareEnv
      await notifyPackingSyncChange(cfEnv, vacationId, {
        type: 'packing-patch',
        patches: [
          useVorgemerkt
            ? {
                op: 'gruppe-gepackt',
                id: packingItemId,
                gruppeId,
                gepackt: false,
                gepackt_vorgemerkt: gepackt,
                gepackt_vorgemerkt_durch: gepackt
                  ? (auth.userContext.mitreisenderId ?? null)
                  : null,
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
        await notifyIntegrationChange(cfEnv, vacationId, {
          packedDelta: gepackt ? 1 : -1,
        })
      }
    }

    return NextResponse.json({ success: true })
  } catch (error) {
    logger.error('Error toggling gruppe status', error, { route: '/api/packing-items/toggle-gruppe' })
    return serverError(error, 'PUT /api/packing-items/toggle-gruppe')
  }
}
