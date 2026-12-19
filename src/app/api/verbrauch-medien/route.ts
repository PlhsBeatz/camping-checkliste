import { NextResponse } from 'next/server'
import {
  getVerbrauchMedien,
  activateVerbrauchMediumFromKatalog,
  createCustomVerbrauchMedium,
} from '@/lib/db/verbrauch'
import { requireWriteWartung, requireReadWartung } from '@/lib/api-auth'
import { isKnownKatalogSchluessel } from '@/lib/verbrauch-medien-katalog'
import { legacyNull, withAuth, zText, zWeight } from '@/lib/api-handler'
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

const listQuery = z.object({ active: z.string().max(5).optional() })

export const GET = withAuth(
  async ({ db, query, tenant }) => {
    const onlyActive = query.active === '1'
    const items = await getVerbrauchMedien(db, tenant.id, { onlyActive })
    return NextResponse.json({ success: true, data: items })
  },
  { modul: 'verbrauch', route: 'GET /api/verbrauch-medien', query: listQuery, permission: requireReadWartung }
)

export const POST = withAuth(
  async ({ db, body, tenant }) => {
    if (body.schluessel) {
      if (!isKnownKatalogSchluessel(body.schluessel)) {
        return NextResponse.json({ error: 'Unbekannter Katalog-Schlüssel' }, { status: 400 })
      }
      const item = await activateVerbrauchMediumFromKatalog(db, tenant.id, body.schluessel)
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

    const item = await createCustomVerbrauchMedium(db, tenant.id, {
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
  },
  { modul: 'verbrauch', route: 'POST /api/verbrauch-medien', schema: createSchema, permission: requireWriteWartung }
)
