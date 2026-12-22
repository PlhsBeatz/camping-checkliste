import { NextResponse } from 'next/server'
import { z } from 'zod'
import { ApiError, withAuth, zText } from '@/lib/api-handler'
import { aendereMandant, ladeMandantDetail } from '@/lib/betrieb/mandanten'

/** Betriebsbereich (#502): Team mit Mitgliedern (E-Mail, Rolle) für die Detailseite */
export const GET = withAuth<{ id: string }>(
  async ({ db, params }) => {
    const detail = await ladeMandantDetail(db, params.id)
    if (!detail) throw new ApiError(404, 'not_found', 'Team nicht gefunden')
    return NextResponse.json({ success: true, data: detail })
  },
  { route: 'GET /api/betrieb/mandanten/[id]', operator: true }
)

const schema = z
  .object({
    name: zText(100).optional(),
    status: z.enum(['aktiv', 'gesperrt']).optional(),
  })
  .refine((b) => (b.name !== undefined && b.name.length > 0) || b.status !== undefined, {
    message: 'Name oder Status angeben',
  })

/** Betriebsbereich (#410): Team umbenennen, sperren oder entsperren */
export const PATCH = withAuth<{ id: string }, typeof schema>(
  async ({ db, body, params, betreiber }) => {
    const mandant = await aendereMandant(db, betreiber, params.id, body)
    if (!mandant) throw new ApiError(404, 'not_found', 'Team nicht gefunden')
    return NextResponse.json({ success: true, data: mandant })
  },
  { route: 'PATCH /api/betrieb/mandanten/[id]', operator: true, schema }
)
