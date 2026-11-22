import { NextRequest, NextResponse } from 'next/server'
import { getDB, type CloudflareEnv } from '@/lib/db/client'
import { getVerbrauchMessung, createVerbrauchEreignis } from '@/lib/db/verbrauch'
import { requireAuth, requireWriteWartung, requireReadWartung } from '@/lib/api-auth'
import { legacyNull, parseJsonBody, serverError, zText } from '@/lib/api-handler'
import { z } from 'zod'
import { zNullableDate } from '@/lib/api-schemas'

const ereignisSchema = z.object({
  menge: z.number().min(-1_000_000).max(1_000_000).nullish().transform(legacyNull),
  datum: zNullableDate,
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
    const messung = await getVerbrauchMessung(db, id)
    if (!messung) {
      return NextResponse.json({ error: 'Nicht gefunden' }, { status: 404 })
    }
    return NextResponse.json({ success: true, data: messung.ereignisse ?? [] })
  } catch (error: unknown) {
    return serverError(error, 'GET /api/verbrauch-messungen/[id]/ereignisse')
  }
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireAuth(request)
    if (auth instanceof NextResponse) return auth
    const writeErr = requireWriteWartung(auth.userContext)
    if (writeErr) return writeErr

    const { id } = await params
    const parsedBody = await parseJsonBody(request, ereignisSchema)
    if (parsedBody instanceof NextResponse) return parsedBody
    const body = parsedBody.data
    if (body.menge == null || !(Number(body.menge) > 0)) {
      return NextResponse.json({ error: 'menge muss > 0 sein' }, { status: 400 })
    }

    const env = process.env as unknown as CloudflareEnv
    const db = await getDB(env)
    const result = await createVerbrauchEreignis(db, {
      messung_id: id,
      menge: Number(body.menge),
      datum: body.datum ?? null,
      notizen: body.notizen ?? null,
    })
    if (!result) {
      return NextResponse.json({ error: 'Ereignis konnte nicht gespeichert werden' }, { status: 400 })
    }
    return NextResponse.json({
      success: true,
      data: { ereignis: result.ereignis, messung: result.messung },
    })
  } catch (error: unknown) {
    return serverError(error, 'POST /api/verbrauch-messungen/[id]/ereignisse')
  }
}
