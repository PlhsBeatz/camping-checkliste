import { NextResponse } from 'next/server'
import { createChecklisteEintrag } from '@/lib/db/checklisten'
import { ApiError, withAuth, zOptId, zText, apiErrorResponse } from '@/lib/api-handler'
import { z } from 'zod'

const createSchema = z.object({
  kategorieId: zOptId.nullish(),
  text: zText(2000).nullish(),
})

export const POST = withAuth<{ id: string }, typeof createSchema>(
  async ({ db, body, params, tenant }) => {
    const kategorieId = body.kategorieId ?? ''
    const text = body.text ?? ''
    if (!kategorieId || !text) {
      return apiErrorResponse(400, 'validation', 'kategorieId und text sind erforderlich')
    }
    const eid = await createChecklisteEintrag(db, tenant.id, params.id, kategorieId, text)
    if (!eid) throw new ApiError(404, 'not_found', 'Kategorie nicht gefunden')
    return NextResponse.json({ success: true, id: eid }, { status: 201 })
  },
  { modul: 'checklisten', route: 'POST /api/checklisten/[id]/eintraege', schema: createSchema, role: 'admin' }
)
