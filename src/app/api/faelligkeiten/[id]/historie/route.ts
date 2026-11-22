import { NextRequest, NextResponse } from 'next/server'
import { getDB, type CloudflareEnv } from '@/lib/db/client'
import {
  getFaelligkeitHistorieView,
  addFaelligkeitHistorie,
  getFaelligkeit,
} from '@/lib/db/wartung'
import { requireAuth, requireWriteWartung, requireReadWartung } from '@/lib/api-auth'
import { legacyNull, parseJsonBody, parseQuery, serverError, zDate, zText } from '@/lib/api-handler'
import { z } from 'zod'

/** Paging; ungültige Werte → Standard (vorher landete NaN als LIMIT/OFFSET im SQL) */
const historieQuery = z.object({
  limit: z.coerce.number().int().min(1).max(100).catch(50).default(50),
  offset: z.coerce.number().int().min(0).max(1_000_000).catch(0).default(0),
})
import { zFaelligkeitEreignisTyp, zNullableDate } from '@/lib/api-schemas'

const historieSchema = z.object({
  ereignis_typ: zFaelligkeitEreignisTyp,
  datum: zDate.nullish().transform(legacyNull),
  notiz: zText(5000).nullish(),
  updateLetzteErledigung: z.boolean().nullish().transform(legacyNull),
  bezug_datum: zNullableDate,
  gueltig_bis: zNullableDate,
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
    const query = parseQuery(request, historieQuery)
    if (query instanceof NextResponse) return query
    const { limit, offset } = query.data

    const env = process.env as unknown as CloudflareEnv
    const db = await getDB(env)
    const view = await getFaelligkeitHistorieView(db, id, limit, offset)
    if (!view) {
      return NextResponse.json({ error: 'Nicht gefunden' }, { status: 404 })
    }
    return NextResponse.json({ success: true, data: view })
  } catch (error: unknown) {
    return serverError(error, 'GET /api/faelligkeiten/[id]/historie')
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
    const parsedBody = await parseJsonBody(request, historieSchema)
    if (parsedBody instanceof NextResponse) return parsedBody
    const body = parsedBody.data

    if (!body.ereignis_typ) {
      return NextResponse.json({ error: 'ereignis_typ erforderlich' }, { status: 400 })
    }

    const env = process.env as unknown as CloudflareEnv
    const db = await getDB(env)
    const exists = await getFaelligkeit(db, id)
    if (!exists) {
      return NextResponse.json({ error: 'Nicht gefunden' }, { status: 404 })
    }

    const entry = await addFaelligkeitHistorie(db, {
      faelligkeit_id: id,
      ereignis_typ: body.ereignis_typ,
      datum: body.datum,
      user_id: auth.userContext.userId,
      notiz: body.notiz,
      updateLetzteErledigung: body.updateLetzteErledigung,
      bezug_datum: body.bezug_datum,
      gueltig_bis: body.gueltig_bis,
    })
    if (!entry) {
      return NextResponse.json({ error: 'Historie konnte nicht gespeichert werden' }, { status: 500 })
    }
    return NextResponse.json({ success: true, data: entry })
  } catch (error: unknown) {
    return serverError(error, 'POST /api/faelligkeiten/[id]/historie')
  }
}
