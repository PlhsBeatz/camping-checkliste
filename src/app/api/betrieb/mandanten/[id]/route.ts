import { NextResponse } from 'next/server'
import { z } from 'zod'
import { ApiError, withAuth, zText } from '@/lib/api-handler'
import { aendereMandant } from '@/lib/betrieb/mandanten'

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
