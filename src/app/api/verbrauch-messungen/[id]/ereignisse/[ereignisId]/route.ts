import { NextRequest, NextResponse } from 'next/server'
import { getDB, type CloudflareEnv } from '@/lib/db/client'
import { updateVerbrauchEreignis, deleteVerbrauchEreignis } from '@/lib/db/verbrauch'
import { requireAuth, requireWriteWartung } from '@/lib/api-auth'
import { legacyNull, parseJsonBody, serverError, zText } from '@/lib/api-handler'
import { z } from 'zod'
import { zNullableDate } from '@/lib/api-schemas'

const ereignisSchema = z.object({
  menge: z.number().min(-1_000_000).max(1_000_000).nullish().transform(legacyNull),
  datum: zNullableDate,
  notizen: zText(5000).nullish(),
})


export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string; ereignisId: string }> }
) {
  try {
    const auth = await requireAuth(request)
    if (auth instanceof NextResponse) return auth
    const writeErr = requireWriteWartung(auth.userContext)
    if (writeErr) return writeErr

    const { id, ereignisId } = await params
    const parsedBody = await parseJsonBody(request, ereignisSchema)
    if (parsedBody instanceof NextResponse) return parsedBody
    const body = parsedBody.data
    const env = process.env as unknown as CloudflareEnv
    const db = await getDB(env)
    const result = await updateVerbrauchEreignis(db, ereignisId, body)
    if (!result || result.ereignis.messung_id !== id) {
      return NextResponse.json({ error: 'Nicht gefunden' }, { status: 404 })
    }
    return NextResponse.json({
      success: true,
      data: { ereignis: result.ereignis, messung: result.messung },
    })
  } catch (error: unknown) {
    return serverError(error, 'PUT /api/verbrauch-messungen/[id]/ereignisse/[ereignisId]')
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string; ereignisId: string }> }
) {
  try {
    const auth = await requireAuth(request)
    if (auth instanceof NextResponse) return auth
    const writeErr = requireWriteWartung(auth.userContext)
    if (writeErr) return writeErr

    const { id, ereignisId } = await params
    const env = process.env as unknown as CloudflareEnv
    const db = await getDB(env)
    const result = await deleteVerbrauchEreignis(db, ereignisId)
    if (!result.ok) {
      return NextResponse.json({ error: 'Nicht gefunden' }, { status: 404 })
    }
    if (result.messung && result.messung.id !== id) {
      return NextResponse.json({ error: 'Nicht gefunden' }, { status: 404 })
    }
    return NextResponse.json({ success: true, data: { messung: result.messung } })
  } catch (error: unknown) {
    return serverError(error, 'DELETE /api/verbrauch-messungen/[id]/ereignisse/[ereignisId]')
  }
}
