import { NextRequest, NextResponse } from 'next/server'
import { getDB, type CloudflareEnv } from '@/lib/db/client'
import {
  getVerbrauchMessung,
  updateVerbrauchMessung,
  deleteVerbrauchMessung,
} from '@/lib/db/verbrauch'
import { requireAuth, requireWriteWartung, requireReadWartung } from '@/lib/api-auth'
import { legacyNull, parseJsonBody, serverError, zOptId, zText } from '@/lib/api-handler'
import { z } from 'zod'
import { zNullableDate } from '@/lib/api-schemas'

const updateSchema = z.object({
  typ: zText(100).nullish().transform(legacyNull),
  urlaub_id: zOptId.nullish(),
  equipment_id: zOptId.nullish(),
  transport_id: zOptId.nullish(),
  messdatum_start: zNullableDate,
  messdatum_ende: zNullableDate,
  wert_start: z.number().min(-1_000_000).max(1_000_000).nullish(),
  wert_ende: z.number().min(-1_000_000).max(1_000_000).nullish(),
  einheit: zText(50).nullish().transform(legacyNull),
  notizen: zText(5000).nullish(),
})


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
    const item = await getVerbrauchMessung(db, id)
    if (!item) {
      return NextResponse.json({ error: 'Nicht gefunden' }, { status: 404 })
    }
    return NextResponse.json({ success: true, data: item })
  } catch (error: unknown) {
    return serverError(error, 'GET /api/verbrauch-messungen/[id]')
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
    const parsedBody = await parseJsonBody(request, updateSchema)
    if (parsedBody instanceof NextResponse) return parsedBody
    const body = parsedBody.data
    const env = process.env as unknown as CloudflareEnv
    const db = await getDB(env)
    const item = await updateVerbrauchMessung(db, id, body)
    if (!item) {
      return NextResponse.json({ error: 'Nicht gefunden' }, { status: 404 })
    }
    return NextResponse.json({ success: true, data: item })
  } catch (error: unknown) {
    return serverError(error, 'PUT /api/verbrauch-messungen/[id]')
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireAuth(request)
    if (auth instanceof NextResponse) return auth
    const writeErr = requireWriteWartung(auth.userContext)
    if (writeErr) return writeErr

    const { id } = await params
    const env = process.env as unknown as CloudflareEnv
    const db = await getDB(env)
    const ok = await deleteVerbrauchMessung(db, id)
    if (!ok) {
      return NextResponse.json({ error: 'Nicht gefunden' }, { status: 404 })
    }
    return NextResponse.json({ success: true })
  } catch (error: unknown) {
    return serverError(error, 'DELETE /api/verbrauch-messungen/[id]')
  }
}
