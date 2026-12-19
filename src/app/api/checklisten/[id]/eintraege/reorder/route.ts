import { NextResponse } from 'next/server'
import { reorderChecklisteEintraege } from '@/lib/db/checklisten'
import { ApiError, withAuth, zId } from '@/lib/api-handler'
import { z } from 'zod'

const reorderSchema = z.object({
  updates: z
    .array(z.object({ id: zId, kategorie_id: zId, reihenfolge: z.number().finite() }))
    .max(2000)
    .nullish(),
})

export const PUT = withAuth<{ id: string }, typeof reorderSchema>(
  async ({ db, body, params, tenant }) => {
    const updates = body.updates
    if (!updates || updates.length === 0) {
      return NextResponse.json({ error: 'updates[] erforderlich' }, { status: 400 })
    }
    const ok = await reorderChecklisteEintraege(db, tenant.id, params.id, updates)
    if (!ok) throw new ApiError(404, 'not_found', 'Eintrag oder Kategorie nicht gefunden')
    return NextResponse.json({ success: true })
  },
  { modul: 'checklisten', route: 'PUT /api/checklisten/[id]/eintraege/reorder', schema: reorderSchema, role: 'admin' }
)
