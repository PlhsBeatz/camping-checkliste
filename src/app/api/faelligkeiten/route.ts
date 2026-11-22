import { NextRequest, NextResponse } from 'next/server'
import { getDB, type CloudflareEnv } from '@/lib/db/client'
import { getFaelligkeiten, createFaelligkeit } from '@/lib/db/wartung'
import { requireAuth, requireWriteWartung, requireReadWartung } from '@/lib/api-auth'
import { legacyNull, parseJsonBody, serverError, zOptId, zText } from '@/lib/api-handler'
import { z } from 'zod'
import { zFaelligkeitKategorie, zFaelligkeitTyp, zIntervallEinheit, zIntervallRhythmus, zIntervallWert, zNullableDate, zWarnungTage } from '@/lib/api-schemas'

const createSchema = z.object({
  name: zText(200).nullish().transform(legacyNull),
  kategorie: zFaelligkeitKategorie.nullish().transform(legacyNull),
  typ: zFaelligkeitTyp.nullish().transform(legacyNull),
  equipment_id: zOptId.nullish(),
  transport_id: zOptId.nullish(),
  bezug_datum: zNullableDate,
  gueltig_bis: zNullableDate,
  letzte_erledigung_am: zNullableDate,
  intervall_einheit: zIntervallEinheit.nullish(),
  intervall_wert: zIntervallWert.nullish(),
  intervall_rhythmus: zIntervallRhythmus.nullish(),
  warnung_tage_vorher: zWarnungTage.nullish().transform(legacyNull),
  sicherheitsrelevant: z.boolean().nullish().transform(legacyNull),
  quittierung_erforderlich: z.boolean().nullish().transform(legacyNull),
  notizen: zText(5000).nullish(),
})


export async function GET(request: NextRequest) {
  try {
    const auth = await requireAuth(request)
    if (auth instanceof NextResponse) return auth
    const readErr = requireReadWartung(auth.userContext)
    if (readErr) return readErr
    const env = process.env as unknown as CloudflareEnv
    const db = await getDB(env)
    const { searchParams } = new URL(request.url)
    const equipmentId = searchParams.get('equipmentId')
    const transportId = searchParams.get('transportId')
    const includeArchived = searchParams.get('includeArchived') === '1'

    const items = await getFaelligkeiten(db, {
      includeArchived,
      equipmentId: equipmentId ?? undefined,
      transportId: transportId ?? undefined,
    })
    const res = NextResponse.json({ success: true, data: items })
    res.headers.set('Cache-Control', 'private, max-age=60, stale-while-revalidate=120')
    return res
  } catch (error: unknown) {
    return serverError(error, 'GET /api/faelligkeiten')
  }
}

export async function POST(request: NextRequest) {
  try {
    const auth = await requireAuth(request)
    if (auth instanceof NextResponse) return auth
    const adminErr = requireWriteWartung(auth.userContext)
    if (adminErr) return adminErr

    const parsedBody = await parseJsonBody(request, createSchema)
    if (parsedBody instanceof NextResponse) return parsedBody
    const body = parsedBody.data
    if (!body.name?.trim() || !body.typ) {
      return NextResponse.json({ error: 'Name und Typ erforderlich' }, { status: 400 })
    }

    const env = process.env as unknown as CloudflareEnv
    const db = await getDB(env)
    const item = await createFaelligkeit(db, {
      name: body.name.trim(),
      kategorie: body.kategorie,
      typ: body.typ,
      equipment_id: body.equipment_id,
      transport_id: body.transport_id,
      bezug_datum: body.bezug_datum,
      gueltig_bis: body.gueltig_bis,
      letzte_erledigung_am: body.letzte_erledigung_am,
      intervall_einheit: body.intervall_einheit,
      intervall_wert: body.intervall_wert,
      intervall_rhythmus: body.intervall_rhythmus,
      warnung_tage_vorher: body.warnung_tage_vorher,
      sicherheitsrelevant: body.sicherheitsrelevant,
      quittierung_erforderlich: body.quittierung_erforderlich,
      notizen: body.notizen,
    })
    if (!item) {
      return NextResponse.json({ error: 'Fälligkeit konnte nicht angelegt werden' }, { status: 500 })
    }
    return NextResponse.json({ success: true, data: item })
  } catch (error: unknown) {
    return serverError(error, 'POST /api/faelligkeiten')
  }
}
