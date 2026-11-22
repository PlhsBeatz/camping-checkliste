import { NextRequest, NextResponse } from 'next/server'
import { getDB, type CloudflareEnv } from '@/lib/db/client'
import {
  getVerbrauchMedien,
  activateVerbrauchMediumFromKatalog,
  createCustomVerbrauchMedium,
} from '@/lib/db/verbrauch'
import { requireAuth, requireWriteWartung, requireReadWartung } from '@/lib/api-auth'
import { isKnownKatalogSchluessel } from '@/lib/verbrauch-medien-katalog'
import { legacyNull, parseJsonBody, serverError, zText, zWeight } from '@/lib/api-handler'
import { z } from 'zod'
import { zVerbrauchMessmodus } from '@/lib/api-schemas'

const createSchema = z.object({
  /** Katalog-Schlüssel aktivieren */
  schluessel: zText(100).nullish().transform(legacyNull),
  name: zText(100).nullish().transform(legacyNull),
  einheit: zText(50).nullish().transform(legacyNull),
  messmodus: zVerbrauchMessmodus.nullish().transform(legacyNull),
  label_wert_start: zText(100).nullish().transform(legacyNull),
  label_wert_ende: zText(100).nullish().transform(legacyNull),
  dichte_kg_pro_l: z.number().min(0).max(100).nullish(),
  leergewicht_kg: zWeight.nullish(),
  sort_order: z.number().int().nullish().transform(legacyNull),
})


export async function GET(request: NextRequest) {
  try {
    const auth = await requireAuth(request)
    if (auth instanceof NextResponse) return auth
    const readErr = requireReadWartung(auth.userContext)
    if (readErr) return readErr

    const { searchParams } = new URL(request.url)
    const onlyActive = searchParams.get('active') === '1'

    const env = process.env as unknown as CloudflareEnv
    const db = await getDB(env)
    const items = await getVerbrauchMedien(db, { onlyActive })
    return NextResponse.json({ success: true, data: items })
  } catch (error: unknown) {
    return serverError(error, 'GET /api/verbrauch-medien')
  }
}

export async function POST(request: NextRequest) {
  try {
    const auth = await requireAuth(request)
    if (auth instanceof NextResponse) return auth
    const writeErr = requireWriteWartung(auth.userContext)
    if (writeErr) return writeErr

    const parsedBody = await parseJsonBody(request, createSchema)
    if (parsedBody instanceof NextResponse) return parsedBody
    const body = parsedBody.data
    const env = process.env as unknown as CloudflareEnv
    const db = await getDB(env)

    if (body.schluessel) {
      if (!isKnownKatalogSchluessel(body.schluessel)) {
        return NextResponse.json({ error: 'Unbekannter Katalog-Schlüssel' }, { status: 400 })
      }
      const item = await activateVerbrauchMediumFromKatalog(db, body.schluessel)
      if (!item) {
        return NextResponse.json({ error: 'Medium konnte nicht aktiviert werden' }, { status: 500 })
      }
      return NextResponse.json({ success: true, data: item })
    }

    if (!body.name?.trim()) {
      return NextResponse.json(
        { error: 'Name oder Katalog-Schlüssel erforderlich' },
        { status: 400 }
      )
    }

    const item = await createCustomVerbrauchMedium(db, {
      name: body.name,
      einheit: body.einheit?.trim() || 'kg',
      messmodus: body.messmodus,
      label_wert_start: body.label_wert_start,
      label_wert_ende: body.label_wert_ende,
      sort_order: body.sort_order,
      dichte_kg_pro_l: body.dichte_kg_pro_l,
      leergewicht_kg: body.leergewicht_kg,
    })
    if (!item) {
      return NextResponse.json({ error: 'Medium konnte nicht angelegt werden' }, { status: 500 })
    }
    return NextResponse.json({ success: true, data: item })
  } catch (error: unknown) {
    return serverError(error, 'POST /api/verbrauch-medien')
  }
}
