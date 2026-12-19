import { NextResponse } from 'next/server'
import {
  getFaelligkeitHistorieView,
  addFaelligkeitHistorie,
  getFaelligkeit,
} from '@/lib/db/wartung'
import { requireWriteWartung, requireReadWartung } from '@/lib/api-auth'
import { legacyNull, withAuth, zDate, zText } from '@/lib/api-handler'
import { z } from 'zod'
import { zFaelligkeitEreignisTyp, zNullableDate } from '@/lib/api-schemas'

/** Paging; ungültige Werte → Standard (vorher landete NaN als LIMIT/OFFSET im SQL) */
const historieQuery = z.object({
  limit: z.coerce.number().int().min(1).max(100).catch(50).default(50),
  offset: z.coerce.number().int().min(0).max(1_000_000).catch(0).default(0),
})

const historieSchema = z.object({
  ereignis_typ: zFaelligkeitEreignisTyp,
  datum: zDate.nullish().transform(legacyNull),
  notiz: zText(5000).nullish(),
  updateLetzteErledigung: z.boolean().nullish().transform(legacyNull),
  bezug_datum: zNullableDate,
  gueltig_bis: zNullableDate,
})

export const GET = withAuth<{ id: string }, undefined, typeof historieQuery>(
  async ({ db, params, query, tenant }) => {
    const { limit, offset } = query
    const view = await getFaelligkeitHistorieView(db, tenant.id, params.id, limit, offset)
    if (!view) {
      return NextResponse.json({ error: 'Nicht gefunden' }, { status: 404 })
    }
    return NextResponse.json({ success: true, data: view })
  },
  { modul: 'wartung', route: 'GET /api/faelligkeiten/[id]/historie', query: historieQuery, permission: requireReadWartung }
)

export const POST = withAuth<{ id: string }, typeof historieSchema>(
  async ({ db, body, params, userContext, tenant }) => {
    const { id } = params

    if (!body.ereignis_typ) {
      return NextResponse.json({ error: 'ereignis_typ erforderlich' }, { status: 400 })
    }

    const exists = await getFaelligkeit(db, tenant.id, id)
    if (!exists) {
      return NextResponse.json({ error: 'Nicht gefunden' }, { status: 404 })
    }

    const entry = await addFaelligkeitHistorie(db, tenant.id, {
      faelligkeit_id: id,
      ereignis_typ: body.ereignis_typ,
      datum: body.datum,
      user_id: userContext.userId,
      notiz: body.notiz,
      updateLetzteErledigung: body.updateLetzteErledigung,
      bezug_datum: body.bezug_datum,
      gueltig_bis: body.gueltig_bis,
    })
    if (!entry) {
      return NextResponse.json({ error: 'Historie konnte nicht gespeichert werden' }, { status: 500 })
    }
    return NextResponse.json({ success: true, data: entry })
  },
  { modul: 'wartung', route: 'POST /api/faelligkeiten/[id]/historie', schema: historieSchema, permission: requireWriteWartung }
)
