import { NextRequest, NextResponse } from 'next/server'
import { CloudflareEnv, getDB } from '@/lib/db/client'
import { getUserReiseGpsMode, updateUserReiseGpsMode } from '@/lib/db/users'
import { requireAuth } from '@/lib/api-auth'
import { parseReiseGpsMode } from '@/lib/reise-gps-settings'
import { legacyNull, parseJsonBody, serverError, zText } from '@/lib/api-handler'
import { z } from 'zod'

const modeSchema = z.object({ mode: zText(50).nullish().transform(legacyNull) })


export async function GET(request: NextRequest) {
  try {
    const auth = await requireAuth(request)
    if (auth instanceof NextResponse) return auth

    const env = process.env as unknown as CloudflareEnv
    const db = await getDB(env)
    const mode = await getUserReiseGpsMode(db, auth.userContext.userId)
    if (!mode) {
      return NextResponse.json({ success: false, error: 'User not found' }, { status: 404 })
    }

    return NextResponse.json({ success: true, data: { mode } })
  } catch (error: unknown) {
    return serverError(error, 'GET /api/profile/reise-gps')
  }
}

export async function PUT(request: NextRequest) {
  try {
    const auth = await requireAuth(request)
    if (auth instanceof NextResponse) return auth

    const parsedBody = await parseJsonBody(request, modeSchema)
    if (parsedBody instanceof NextResponse) return parsedBody
    const body = parsedBody.data
    const mode = parseReiseGpsMode(body.mode)
    if (body.mode !== 'auto' && body.mode !== 'on' && body.mode !== 'off') {
      return NextResponse.json(
        { success: false, error: 'mode muss auto, on oder off sein' },
        { status: 400 }
      )
    }

    const env = process.env as unknown as CloudflareEnv
    const db = await getDB(env)
    const ok = await updateUserReiseGpsMode(db, auth.userContext.userId, mode)
    if (!ok) {
      return NextResponse.json({ success: false, error: 'Speichern fehlgeschlagen' }, { status: 500 })
    }

    return NextResponse.json({ success: true, data: { mode } })
  } catch (error: unknown) {
    return serverError(error, 'PUT /api/profile/reise-gps')
  }
}
