import { NextResponse } from 'next/server'
import { updateChecklisteKategorie, deleteChecklisteKategorie } from '@/lib/db/checklisten'
import { ApiError, withAuth, zReihenfolge, zText } from '@/lib/api-handler'
import { z } from 'zod'

type Params = { id: string; kategorieId: string }

const updateSchema = z.object({
  titel: zText(300).nullish(),
  reihenfolge: zReihenfolge,
})

export const PUT = withAuth<Params, typeof updateSchema>(
  async ({ db, body, params, tenant }) => {
    const titel = body.titel ?? undefined
    const reihenfolge = body.reihenfolge
    if (titel === undefined && reihenfolge === undefined) {
      return NextResponse.json({ error: 'titel und/oder reihenfolge erwartet' }, { status: 400 })
    }
    if (titel !== undefined && !titel) {
      return NextResponse.json({ error: 'titel darf nicht leer sein' }, { status: 400 })
    }
    const ok = await updateChecklisteKategorie(db, tenant.id, params.id, params.kategorieId, { titel, reihenfolge })
    if (!ok) throw new ApiError(404, 'not_found', 'Kategorie nicht gefunden')
    return NextResponse.json({ success: true })
  },
  { modul: 'checklisten', route: 'PUT /api/checklisten/[id]/kategorien/[kategorieId]', schema: updateSchema, role: 'admin' }
)

export const DELETE = withAuth<Params>(
  async ({ db, params, tenant }) => {
    const ok = await deleteChecklisteKategorie(db, tenant.id, params.id, params.kategorieId)
    if (!ok) throw new ApiError(404, 'not_found', 'Kategorie nicht gefunden')
    return NextResponse.json({ success: true })
  },
  { modul: 'checklisten', route: 'DELETE /api/checklisten/[id]/kategorien/[kategorieId]', role: 'admin' }
)
