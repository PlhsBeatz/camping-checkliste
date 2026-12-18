import { NextResponse } from 'next/server'
import { z } from 'zod'
import { ApiError, withAuth, zText } from '@/lib/api-handler'
import { setzeLizenz } from '@/lib/betrieb/mandanten'

const schema = z.object({
  lizenz: zText(50).nullable(),
  lizenz_bis: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Datum als JJJJ-MM-TT')
    .nullable(),
})

/** Betriebsbereich (#410): Lizenz und Ablaufdatum eines Teams */
export const PUT = withAuth<{ id: string }, typeof schema>(
  async ({ db, body, params, betreiber }) => {
    const mandant = await setzeLizenz(db, betreiber, params.id, {
      lizenz: body.lizenz?.trim() || null,
      lizenz_bis: body.lizenz_bis,
    })
    if (!mandant) throw new ApiError(404, 'not_found', 'Team nicht gefunden')
    return NextResponse.json({ success: true, data: mandant })
  },
  { route: 'PUT /api/betrieb/mandanten/[id]/lizenz', operator: true, schema }
)
