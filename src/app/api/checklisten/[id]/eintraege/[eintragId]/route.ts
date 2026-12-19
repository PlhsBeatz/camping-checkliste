import { NextResponse } from 'next/server'
import {
  updateChecklisteEintrag,
  deleteChecklisteEintrag,
  setChecklisteEintragErledigt,
} from '@/lib/db/checklisten'
import { ApiError, withAuth, zOptId, zReihenfolge, zText } from '@/lib/api-handler'
import { z } from 'zod'

type Params = { id: string; eintragId: string }

const updateSchema = z.object({
  text: zText(2000).nullish(),
  kategorieId: zOptId.nullish(),
  reihenfolge: zReihenfolge,
})

const erledigtSchema = z.object({ erledigt: z.boolean().optional() })

export const PUT = withAuth<Params, typeof updateSchema>(
  async ({ db, body, params, tenant }) => {
    const text = body.text ?? undefined
    const kategorie_id = body.kategorieId ?? undefined
    const reihenfolge = body.reihenfolge
    if (text === undefined && kategorie_id === undefined && reihenfolge === undefined) {
      return NextResponse.json({ error: 'text, kategorieId und/oder reihenfolge erwartet' }, { status: 400 })
    }
    if (text !== undefined && !text) {
      return NextResponse.json({ error: 'text darf nicht leer sein' }, { status: 400 })
    }
    const ok = await updateChecklisteEintrag(db, tenant.id, params.id, params.eintragId, {
      text,
      kategorie_id,
      reihenfolge,
    })
    if (!ok) throw new ApiError(404, 'not_found', 'Eintrag nicht gefunden')
    return NextResponse.json({ success: true })
  },
  { modul: 'checklisten', route: 'PUT /api/checklisten/[id]/eintraege/[eintragId]', schema: updateSchema, role: 'admin' }
)

/** Abhaken – dürfen alle Angemeldeten */
export const PATCH = withAuth<Params, typeof erledigtSchema>(
  async ({ db, body, params, tenant }) => {
    if (typeof body.erledigt !== 'boolean') {
      return NextResponse.json({ error: 'erledigt (boolean) erforderlich' }, { status: 400 })
    }
    const ok = await setChecklisteEintragErledigt(db, tenant.id, params.id, params.eintragId, body.erledigt)
    if (!ok) {
      return NextResponse.json({ error: 'Eintrag nicht gefunden' }, { status: 404 })
    }
    return NextResponse.json({ success: true })
  },
  { modul: 'checklisten', route: 'PATCH /api/checklisten/[id]/eintraege/[eintragId]', schema: erledigtSchema }
)

export const DELETE = withAuth<Params>(
  async ({ db, params, tenant }) => {
    const ok = await deleteChecklisteEintrag(db, tenant.id, params.id, params.eintragId)
    if (!ok) throw new ApiError(404, 'not_found', 'Eintrag nicht gefunden')
    return NextResponse.json({ success: true })
  },
  { modul: 'checklisten', route: 'DELETE /api/checklisten/[id]/eintraege/[eintragId]', role: 'admin' }
)
