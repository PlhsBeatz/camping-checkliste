import { NextResponse } from 'next/server'
import { createChecklisteEintrag } from '@/lib/db/checklisten'
import { withAuth, zOptId, zText } from '@/lib/api-handler'
import { z } from 'zod'

const createSchema = z.object({
  kategorieId: zOptId.nullish(),
  text: zText(2000).nullish(),
})

export const POST = withAuth<{ id: string }, typeof createSchema>(
  async ({ db, body, params }) => {
    const kategorieId = body.kategorieId ?? ''
    const text = body.text ?? ''
    if (!kategorieId || !text) {
      return NextResponse.json({ error: 'kategorieId und text sind erforderlich' }, { status: 400 })
    }
    const eid = await createChecklisteEintrag(db, params.id, kategorieId, text)
    if (!eid) {
      return NextResponse.json({ error: 'Eintrag konnte nicht angelegt werden' }, { status: 400 })
    }
    return NextResponse.json({ success: true, id: eid }, { status: 201 })
  },
  { route: 'POST /api/checklisten/[id]/eintraege', schema: createSchema, role: 'admin' }
)
