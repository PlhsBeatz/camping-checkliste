import { NextRequest, NextResponse } from 'next/server'
import { getDB, type CloudflareEnv } from '@/lib/db/client'
import { getVerbrauchMessungen, createVerbrauchMessung } from '@/lib/db/verbrauch'
import { requireAuth, requireWriteWartung, requireReadWartung } from '@/lib/api-auth'
import { verbrauchUebersichtCutoffYmd } from '@/lib/verbrauch-uebersicht'
import { legacyNull, parseJsonBody, serverError, zOptId, zText } from '@/lib/api-handler'
import { z } from 'zod'
import { zNullableDate } from '@/lib/api-schemas'

const createSchema = z.object({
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


export async function GET(request: NextRequest) {
  try {
    const auth = await requireAuth(request)
    if (auth instanceof NextResponse) return auth
    const readErr = requireReadWartung(auth.userContext)
    if (readErr) return readErr
    const { searchParams } = new URL(request.url)
    const typ = searchParams.get('typ')
    const urlaubId = searchParams.get('urlaubId')
    const sinceParam = searchParams.get('since')
    const all = searchParams.get('all') === '1'
    const ereignisseParam = searchParams.get('ereignisse')
    const withEreignisse = ereignisseParam !== '0'

    const sinceYmd = all
      ? undefined
      : sinceParam && /^\d{4}-\d{2}-\d{2}$/.test(sinceParam)
        ? sinceParam
        : verbrauchUebersichtCutoffYmd()

    const env = process.env as unknown as CloudflareEnv
    const db = await getDB(env)
    const items = await getVerbrauchMessungen(db, {
      typ: typ ?? undefined,
      urlaubId: urlaubId ?? undefined,
      sinceYmd,
      withEreignisse,
    })
    return NextResponse.json({ success: true, data: items })
  } catch (error: unknown) {
    return serverError(error, 'GET /api/verbrauch-messungen')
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
    if (!body.typ) {
      return NextResponse.json({ error: 'typ ist erforderlich' }, { status: 400 })
    }

    const env = process.env as unknown as CloudflareEnv
    const db = await getDB(env)
    const item = await createVerbrauchMessung(db, body)
    if (!item) {
      return NextResponse.json(
        { error: 'Messung konnte nicht gespeichert werden (Medium aktiv?)' },
        { status: 400 }
      )
    }
    return NextResponse.json({ success: true, data: item })
  } catch (error: unknown) {
    return serverError(error, 'POST /api/verbrauch-messungen')
  }
}
