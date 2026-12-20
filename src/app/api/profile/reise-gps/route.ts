import { NextResponse } from 'next/server'
import { getUserReiseGpsMode, updateUserReiseGpsMode } from '@/lib/db/users'
import { parseReiseGpsMode } from '@/lib/reise-gps-settings'
import { legacyNull, withAuth, zText, apiErrorResponse } from '@/lib/api-handler'
import { z } from 'zod'

const modeSchema = z.object({ mode: zText(50).nullish().transform(legacyNull) })

export const GET = withAuth(
  async ({ db, userContext }) => {
    const mode = await getUserReiseGpsMode(db, userContext.userId)
    if (!mode) {
      return apiErrorResponse(404, 'not_found', 'User not found')
    }

    return NextResponse.json({ success: true, data: { mode } })
  },
  { route: 'GET /api/profile/reise-gps' }
)

export const PUT = withAuth(
  async ({ db, body, userContext }) => {    const mode = parseReiseGpsMode(body.mode)
    if (body.mode !== 'auto' && body.mode !== 'on' && body.mode !== 'off') {
      return apiErrorResponse(400, 'validation', 'mode muss auto, on oder off sein')
    }

    const ok = await updateUserReiseGpsMode(db, userContext.userId, mode)
    if (!ok) {
      return apiErrorResponse(500, 'internal', 'Speichern fehlgeschlagen')
    }

    return NextResponse.json({ success: true, data: { mode } })
  },
  { route: 'PUT /api/profile/reise-gps', schema: modeSchema }
)
