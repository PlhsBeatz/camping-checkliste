import { NextRequest, NextResponse } from 'next/server'
import { getDB, type CloudflareEnv } from '@/lib/db/client'
import {
  getVerbrauchMedium,
  updateVerbrauchMedium,
  deleteVerbrauchMedium,
} from '@/lib/db/verbrauch'
import { requireAuth, requireWriteWartung, requireReadWartung } from '@/lib/api-auth'
import { legacyNull, parseJsonBody, serverError, zText, zWeight } from '@/lib/api-handler'
import { z } from 'zod'
import { zVerbrauchMessmodus } from '@/lib/api-schemas'

const updateSchema = z.object({
  name: zText(100).nullish().transform(legacyNull),
  einheit: zText(50).nullish().transform(legacyNull),
  messmodus: zVerbrauchMessmodus.nullish().transform(legacyNull),
  label_wert_start: zText(100).nullish().transform(legacyNull),
  label_wert_ende: zText(100).nullish().transform(legacyNull),
  dichte_kg_pro_l: z.number().min(0).max(100).nullish(),
  leergewicht_kg: zWeight.nullish(),
  sort_order: z.number().int().nullish().transform(legacyNull),
  ist_aktiv: z.boolean().nullish().transform(legacyNull),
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
    const item = await getVerbrauchMedium(db, id)
    if (!item) {
      return NextResponse.json({ error: 'Nicht gefunden' }, { status: 404 })
    }
    return NextResponse.json({ success: true, data: item })
  } catch (error: unknown) {
    return serverError(error, 'GET /api/verbrauch-medien/[id]')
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
    const item = await updateVerbrauchMedium(db, id, body)
    if (!item) {
      return NextResponse.json({ error: 'Nicht gefunden' }, { status: 404 })
    }
    return NextResponse.json({ success: true, data: item })
  } catch (error: unknown) {
    return serverError(error, 'PUT /api/verbrauch-medien/[id]')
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
    const ok = await deleteVerbrauchMedium(db, id)
    if (!ok) {
      return NextResponse.json({ error: 'Nicht gefunden' }, { status: 404 })
    }
    return NextResponse.json({ success: true })
  } catch (error: unknown) {
    return serverError(error, 'DELETE /api/verbrauch-medien/[id]')
  }
}
