import { NextResponse } from 'next/server'
import { getMitreisendeBerechtigungen, setMitreisendeBerechtigungen } from '@/lib/db/users'
import { legacyNull, withAuth } from '@/lib/api-handler'
import { z } from 'zod'
import { zTextList } from '@/lib/api-schemas'

const berechtigungenSchema = z.object({ berechtigungen: zTextList(50, 100).nullish().transform(legacyNull) })

export const GET = withAuth<{ id: string }>(
  async ({ db, params }) => {
    const { id } = params
    if (!id) {
      return NextResponse.json({ error: 'id erforderlich' }, { status: 400 })
    }

    const berechtigungen = await getMitreisendeBerechtigungen(db, id)
    return NextResponse.json({ success: true, data: berechtigungen })
  },
  { route: 'GET /api/mitreisende/[id]/berechtigungen', role: 'admin' }
)

export const PUT = withAuth<{ id: string }, typeof berechtigungenSchema>(
  async ({ db, params, body }) => {
    const { id } = params
    if (!id) {
      return NextResponse.json({ error: 'id erforderlich' }, { status: 400 })
    }

    const berechtigungen = Array.isArray(body.berechtigungen) ? body.berechtigungen : []
    const success = await setMitreisendeBerechtigungen(db, id, berechtigungen)
    if (!success) {
      return NextResponse.json({ error: 'Speichern fehlgeschlagen' }, { status: 500 })
    }
    return NextResponse.json({ success: true })
  },
  { route: 'PUT /api/mitreisende/[id]/berechtigungen', schema: berechtigungenSchema, role: 'admin' }
)
