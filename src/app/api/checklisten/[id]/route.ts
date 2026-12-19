import { NextResponse } from 'next/server'
import { updateCheckliste, deleteCheckliste } from '@/lib/db/checklisten'
import { isChecklisteHubAnlass } from '@/lib/checkliste-hub-anlass'
import { ApiError, withAuth, zReihenfolge, zText } from '@/lib/api-handler'
import { z } from 'zod'

const updateSchema = z.object({
  titel: zText(300).nullish(),
  reihenfolge: zReihenfolge,
  /** Unbekannte Werte werden ignoriert */
  hub_anlass: z.unknown().optional(),
})

export const PUT = withAuth<{ id: string }, typeof updateSchema>(
  async ({ db, body, params, tenant }) => {
    const titel = body.titel ?? undefined
    const reihenfolge = body.reihenfolge
    const hub_anlass = isChecklisteHubAnlass(body.hub_anlass) ? body.hub_anlass : undefined
    if (titel === undefined && reihenfolge === undefined && hub_anlass === undefined) {
      return NextResponse.json({ error: 'titel, reihenfolge und/oder hub_anlass erwartet' }, { status: 400 })
    }
    if (titel !== undefined && !titel) {
      return NextResponse.json({ error: 'titel darf nicht leer sein' }, { status: 400 })
    }
    const ok = await updateCheckliste(db, tenant.id, params.id, { titel, reihenfolge, hub_anlass })
    if (!ok) throw new ApiError(404, 'not_found', 'Checkliste nicht gefunden')
    return NextResponse.json({ success: true })
  },
  { modul: 'checklisten', route: 'PUT /api/checklisten/[id]', schema: updateSchema, role: 'admin' }
)

export const DELETE = withAuth<{ id: string }>(
  async ({ db, params, tenant }) => {
    const ok = await deleteCheckliste(db, tenant.id, params.id)
    if (!ok) throw new ApiError(404, 'not_found', 'Checkliste nicht gefunden')
    return NextResponse.json({ success: true })
  },
  { modul: 'checklisten', route: 'DELETE /api/checklisten/[id]', role: 'admin' }
)
