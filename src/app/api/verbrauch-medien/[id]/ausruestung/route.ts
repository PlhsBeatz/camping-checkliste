import { NextRequest, NextResponse } from 'next/server'
import { getDB, type CloudflareEnv } from '@/lib/db/client'
import {
  getVerbrauchMedium,
  getVerbrauchMedienAusruestungLinks,
  setVerbrauchMediumAusruestung,
} from '@/lib/db/verbrauch'
import { requireAuth, requireWriteWartung, requireReadWartung } from '@/lib/api-auth'
import { legacyNull, parseJsonBody, serverError } from '@/lib/api-handler'
import { z } from 'zod'

const ausruestungSchema = z.object({ equipment_ids: z.unknown().nullish().transform(legacyNull) })


export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireAuth(request)
    if (auth instanceof NextResponse) return auth
    const readErr = requireReadWartung(auth.userContext)
    if (readErr) return readErr

    const { id } = await params
    const env = process.env as unknown as CloudflareEnv
    const db = await getDB(env)
    const medium = await getVerbrauchMedium(db, id)
    if (!medium) {
      return NextResponse.json({ error: 'Nicht gefunden' }, { status: 404 })
    }
    const links = await getVerbrauchMedienAusruestungLinks(db, id)
    return NextResponse.json({ success: true, data: links })
  } catch (error: unknown) {
    return serverError(error, 'GET /api/verbrauch-medien/[id]/ausruestung')
  }
}

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireAuth(request)
    if (auth instanceof NextResponse) return auth
    const writeErr = requireWriteWartung(auth.userContext)
    if (writeErr) return writeErr

    const { id } = await params
    const parsedBody = await parseJsonBody(request, ausruestungSchema)
    if (parsedBody instanceof NextResponse) return parsedBody
    const body = parsedBody.data
    const equipmentIds = Array.isArray(body.equipment_ids)
      ? body.equipment_ids.filter((x): x is string => typeof x === 'string')
      : []

    const env = process.env as unknown as CloudflareEnv
    const db = await getDB(env)
    const medium = await getVerbrauchMedium(db, id)
    if (!medium) {
      return NextResponse.json({ error: 'Nicht gefunden' }, { status: 404 })
    }

    const links = await setVerbrauchMediumAusruestung(db, id, equipmentIds)
    return NextResponse.json({ success: true, data: links })
  } catch (error: unknown) {
    return serverError(error, 'PUT /api/verbrauch-medien/[id]/ausruestung')
  }
}
