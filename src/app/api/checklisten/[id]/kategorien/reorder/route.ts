import { NextResponse } from 'next/server'
import { reorderChecklisteKategorien } from '@/lib/db/checklisten'
import { withAuth, zIdList } from '@/lib/api-handler'
import { z } from 'zod'

const reorderSchema = z.object({ orderedIds: zIdList(1000).nullish() })

export const PUT = withAuth<{ id: string }, typeof reorderSchema>(
  async ({ db, body, params }) => {
    const orderedIds = body.orderedIds
    if (!orderedIds || orderedIds.length === 0) {
      return NextResponse.json({ error: 'orderedIds (string[]) erforderlich' }, { status: 400 })
    }
    const ok = await reorderChecklisteKategorien(db, params.id, orderedIds)
    if (!ok) {
      return NextResponse.json({ error: 'Sortierung fehlgeschlagen' }, { status: 400 })
    }
    return NextResponse.json({ success: true })
  },
  { route: 'PUT /api/checklisten/[id]/kategorien/reorder', schema: reorderSchema, role: 'admin' }
)
