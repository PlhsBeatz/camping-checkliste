import { NextResponse } from 'next/server'
import { reorderChecklisteKategorien } from '@/lib/db/checklisten'
import { ApiError, withAuth, zIdList, apiErrorResponse } from '@/lib/api-handler'
import { z } from 'zod'

const reorderSchema = z.object({ orderedIds: zIdList(1000).nullish() })

export const PUT = withAuth<{ id: string }, typeof reorderSchema>(
  async ({ db, body, params, tenant }) => {
    const orderedIds = body.orderedIds
    if (!orderedIds || orderedIds.length === 0) {
      return apiErrorResponse(400, 'validation', 'orderedIds (string[]) erforderlich')
    }
    const ok = await reorderChecklisteKategorien(db, tenant.id, params.id, orderedIds)
    if (!ok) throw new ApiError(404, 'not_found', 'Checkliste nicht gefunden')
    return NextResponse.json({ success: true })
  },
  { modul: 'checklisten', route: 'PUT /api/checklisten/[id]/kategorien/reorder', schema: reorderSchema, role: 'admin' }
)
