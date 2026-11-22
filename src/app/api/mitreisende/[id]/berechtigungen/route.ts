import { NextRequest, NextResponse } from 'next/server'
import { getDB, CloudflareEnv } from '@/lib/db/client'
import { getMitreisendeBerechtigungen, setMitreisendeBerechtigungen } from '@/lib/db/users'
import { requireAuth, requireAdmin } from '@/lib/api-auth'
import { logger } from '@/lib/logger'
import { legacyNull, parseJsonBody, serverError } from '@/lib/api-handler'
import { z } from 'zod'
import { zTextList } from '@/lib/api-schemas'

const berechtigungenSchema = z.object({ berechtigungen: zTextList(50, 100).nullish().transform(legacyNull) })


export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireAuth(_request)
    if (auth instanceof NextResponse) return auth
    const adminCheck = requireAdmin(auth.userContext)
    if (adminCheck) return adminCheck

    const { id } = await params
    if (!id) {
      return NextResponse.json({ error: 'id erforderlich' }, { status: 400 })
    }

    const env = process.env as unknown as CloudflareEnv
    const db = await getDB(env)
    const berechtigungen = await getMitreisendeBerechtigungen(db, id)
    return NextResponse.json({ success: true, data: berechtigungen })
  } catch (error) {
    logger.error('Error fetching berechtigungen', error, { route: '/api/mitreisende/[id]/berechtigungen' })
    return serverError(error, 'GET /api/mitreisende/[id]/berechtigungen')
  }
}

export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const auth = await requireAuth(request)
    if (auth instanceof NextResponse) return auth
    const adminCheck = requireAdmin(auth.userContext)
    if (adminCheck) return adminCheck

    const { id } = await params
    if (!id) {
      return NextResponse.json({ error: 'id erforderlich' }, { status: 400 })
    }

    const parsedBody = await parseJsonBody(request, berechtigungenSchema)
    if (parsedBody instanceof NextResponse) return parsedBody
    const body = parsedBody.data
    const berechtigungen = Array.isArray(body.berechtigungen) ? body.berechtigungen : []

    const env = process.env as unknown as CloudflareEnv
    const db = await getDB(env)
    const success = await setMitreisendeBerechtigungen(db, id, berechtigungen)
    if (!success) {
      return NextResponse.json({ error: 'Speichern fehlgeschlagen' }, { status: 500 })
    }
    return NextResponse.json({ success: true })
  } catch (error) {
    logger.error('Error saving berechtigungen', error, { route: '/api/mitreisende/[id]/berechtigungen' })
    return serverError(error, 'PUT /api/mitreisende/[id]/berechtigungen')
  }
}
