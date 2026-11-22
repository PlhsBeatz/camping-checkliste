import { NextRequest, NextResponse } from 'next/server'
import { getDB, type CloudflareEnv } from '@/lib/db/client'
import {
  getFaelligkeit,
  getFaelligkeitHistorieEntry,
  updateFaelligkeitHistorie,
  deleteFaelligkeitHistorie,
} from '@/lib/db/wartung'
import { requireAuth, requireWriteWartung } from '@/lib/api-auth'
import { legacyNull, parseJsonBody, serverError, zDate, zText } from '@/lib/api-handler'
import { z } from 'zod'
import { zFaelligkeitEreignisTyp } from '@/lib/api-schemas'

const historieUpdateSchema = z.object({
  ereignis_typ: zFaelligkeitEreignisTyp.nullish().transform(legacyNull),
  datum: zDate.nullish().transform(legacyNull),
  notiz: zText(5000).nullish(),
})


export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string; historieId: string }> }
) {
  try {
    const auth = await requireAuth(request)
    if (auth instanceof NextResponse) return auth
    const adminErr = requireWriteWartung(auth.userContext)
    if (adminErr) return adminErr

    const { id, historieId } = await params
    const parsedBody = await parseJsonBody(request, historieUpdateSchema)
    if (parsedBody instanceof NextResponse) return parsedBody
    const body = parsedBody.data

    const env = process.env as unknown as CloudflareEnv
    const db = await getDB(env)
    const exists = await getFaelligkeit(db, id)
    if (!exists) {
      return NextResponse.json({ error: 'Nicht gefunden' }, { status: 404 })
    }

    const existing = await getFaelligkeitHistorieEntry(db, historieId)
    if (!existing || existing.faelligkeit_id !== id) {
      return NextResponse.json({ error: 'Historieneintrag nicht gefunden' }, { status: 404 })
    }

    const entry = await updateFaelligkeitHistorie(db, historieId, body)
    if (!entry) {
      return NextResponse.json({ error: 'Historie konnte nicht aktualisiert werden' }, { status: 500 })
    }
    return NextResponse.json({ success: true, data: entry })
  } catch (error: unknown) {
    return serverError(error, 'PUT /api/faelligkeiten/[id]/historie/[historieId]')
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string; historieId: string }> }
) {
  try {
    const auth = await requireAuth(request)
    if (auth instanceof NextResponse) return auth
    const adminErr = requireWriteWartung(auth.userContext)
    if (adminErr) return adminErr

    const { id, historieId } = await params
    const env = process.env as unknown as CloudflareEnv
    const db = await getDB(env)
    const exists = await getFaelligkeit(db, id)
    if (!exists) {
      return NextResponse.json({ error: 'Nicht gefunden' }, { status: 404 })
    }

    const existing = await getFaelligkeitHistorieEntry(db, historieId)
    if (!existing || existing.faelligkeit_id !== id) {
      return NextResponse.json({ error: 'Historieneintrag nicht gefunden' }, { status: 404 })
    }

    const ok = await deleteFaelligkeitHistorie(db, historieId)
    if (!ok) {
      return NextResponse.json({ error: 'Historie konnte nicht gelöscht werden' }, { status: 500 })
    }
    return NextResponse.json({ success: true })
  } catch (error: unknown) {
    return serverError(error, 'DELETE /api/faelligkeiten/[id]/historie/[historieId]')
  }
}
