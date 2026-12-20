import { NextResponse } from 'next/server'
import { getCampingplatzById, reorderCampingplatzFotos } from '@/lib/db/campingplaetze'
import { legacyNull, withAuth, zIdList, apiErrorResponse } from '@/lib/api-handler'
import { z } from 'zod'

const reorderSchema = z.object({ orderedIds: zIdList(500).nullish().transform(legacyNull) })

export const POST = withAuth<{ id: string }, typeof reorderSchema>(
  async ({ db, body, params, tenant }) => {
    const { id: campingplatzId } = params
    if (!campingplatzId) {
      return apiErrorResponse(400, 'validation', 'Fehlende ID')
    }

    const orderedIds = body.orderedIds
    if (!Array.isArray(orderedIds) || orderedIds.length === 0) {
      return apiErrorResponse(400, 'validation', 'orderedIds erforderlich')
    }

    const cp = await getCampingplatzById(db, tenant.id, campingplatzId)
    if (!cp) {
      return apiErrorResponse(404, 'not_found', 'Nicht gefunden')
    }

    const ok = await reorderCampingplatzFotos(db, tenant.id, campingplatzId, orderedIds)
    if (!ok) {
      return apiErrorResponse(500, 'internal', 'Sortierung fehlgeschlagen')
    }

    return NextResponse.json({ success: true })
  },
  { route: 'POST /api/campingplaetze/[id]/fotos/reorder', role: 'admin', schema: reorderSchema }
)
