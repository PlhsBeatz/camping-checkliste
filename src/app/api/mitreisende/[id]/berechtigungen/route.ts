import { NextResponse } from 'next/server'
import { getMitreisendeBerechtigungenImTeam, setMitreisendeBerechtigungen } from '@/lib/db/users'
import { ApiError, legacyNull, withAuth } from '@/lib/api-handler'
import { z } from 'zod'
import { zTextList } from '@/lib/api-schemas'

const berechtigungenSchema = z.object({ berechtigungen: zTextList(50, 100).nullish().transform(legacyNull) })

export const GET = withAuth<{ id: string }>(
  async ({ db, params, tenant }) => {
    const { id } = params
    if (!id) {
      return NextResponse.json({ error: 'id erforderlich' }, { status: 400 })
    }

    const berechtigungen = await getMitreisendeBerechtigungenImTeam(db, tenant.id, id)
    if (berechtigungen === null) throw new ApiError(404, 'not_found', 'Mitreisender nicht gefunden')
    return NextResponse.json({ success: true, data: berechtigungen })
  },
  { route: 'GET /api/mitreisende/[id]/berechtigungen', role: 'admin' }
)

export const PUT = withAuth<{ id: string }, typeof berechtigungenSchema>(
  async ({ db, params, body, tenant }) => {
    const { id } = params
    if (!id) {
      return NextResponse.json({ error: 'id erforderlich' }, { status: 400 })
    }

    const berechtigungen = Array.isArray(body.berechtigungen) ? body.berechtigungen : []
    const success = await setMitreisendeBerechtigungen(db, tenant.id, id, berechtigungen)
    if (success === null) throw new ApiError(404, 'not_found', 'Mitreisender nicht gefunden')
    if (!success) {
      return NextResponse.json({ error: 'Speichern fehlgeschlagen' }, { status: 500 })
    }
    return NextResponse.json({ success: true })
  },
  { route: 'PUT /api/mitreisende/[id]/berechtigungen', schema: berechtigungenSchema, role: 'admin' }
)
