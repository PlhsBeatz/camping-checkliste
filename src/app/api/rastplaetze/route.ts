import { NextRequest, NextResponse } from 'next/server'
import { CloudflareEnv, getDB } from '@/lib/db/client'
import {
  getRastplaetze,
  getRastplatzById,
  createRastplatz,
  updateRastplatz,
  deleteRastplatz,
  archiveRastplatz,
} from '@/lib/db/rastplaetze'
import type { RastplatzBewertung, RastplatzKategorie } from '@/lib/db/types'
import { requireAuth, requireAdmin } from '@/lib/api-auth'
import { sanitizeStoredPlaceFields } from '@/lib/place-value-normalize'
import { legacyNull, parseJsonBody, serverError, zOptId, zText } from '@/lib/api-handler'
import { z } from 'zod'
import { zLat, zLng, zNullableDate, zTextList } from '@/lib/api-schemas'

const createSchema = z.object({
  name: zText(300).nullish().transform(legacyNull),
  bewertung: z.enum(['empfehlung', 'no_go']).nullish().transform(legacyNull),
  kategorie: z.enum(['rastplatz', 'tankstelle', 'parkplatz', 'autohof', 'restaurant', 'sonstiges']).nullish().transform(legacyNull),
  merkmale: zTextList(50, 100).nullish().transform(legacyNull),
  bemerkungen: zText(5000).nullish(),
  adresse: zText(500).nullish(),
  ort: zText(200).nullish(),
  land: zText(100).nullish(),
  bundesland: zText(100).nullish(),
  lat: zLat.nullish().transform(legacyNull),
  lng: zLng.nullish().transform(legacyNull),
  google_place_id: zText(300).nullish(),
  entdeckt_urlaub_id: zOptId.nullish(),
  entdeckt_am: zNullableDate,
})

const updateSchema = z.object({
  id: zOptId.nullish().transform(legacyNull),
  is_archived: z.boolean().nullish().transform(legacyNull),
  name: zText(300).nullish().transform(legacyNull),
  bewertung: z.enum(['empfehlung', 'no_go']).nullish().transform(legacyNull),
  kategorie: z.enum(['rastplatz', 'tankstelle', 'parkplatz', 'autohof', 'restaurant', 'sonstiges']).nullish().transform(legacyNull),
  merkmale: zTextList(50, 100).nullish().transform(legacyNull),
  bemerkungen: zText(5000).nullish(),
  adresse: zText(500).nullish(),
  ort: zText(200).nullish(),
  land: zText(100).nullish(),
  bundesland: zText(100).nullish(),
  lat: zLat.nullish().transform(legacyNull),
  lng: zLng.nullish().transform(legacyNull),
  google_place_id: zText(300).nullish(),
})


export async function GET(request: NextRequest) {
  try {
    const auth = await requireAuth(request)
    if (auth instanceof NextResponse) return auth
    const { searchParams } = new URL(request.url)
    const includeArchived = searchParams.get('includeArchived') === 'true'
    const env = process.env as unknown as CloudflareEnv
    const db = await getDB(env)
    const data = await getRastplaetze(db, { includeArchived })
    return NextResponse.json({ success: true, data })
  } catch (error: unknown) {
    return serverError(error, 'GET /api/rastplaetze')
  }
}

export async function POST(request: NextRequest) {
  try {
    const auth = await requireAuth(request)
    if (auth instanceof NextResponse) return auth
    const adminErr = requireAdmin(auth.userContext)
    if (adminErr) return adminErr

    const env = process.env as unknown as CloudflareEnv
    const db = await getDB(env)
    const parsedBody = await parseJsonBody(request, createSchema)
    if (parsedBody instanceof NextResponse) return parsedBody
    const body = parsedBody.data

    if (!body.name || !body.bewertung || !body.kategorie || body.lat == null || body.lng == null) {
      return NextResponse.json(
        { success: false, error: 'name, bewertung, kategorie, lat und lng sind erforderlich' },
        { status: 400 }
      )
    }

    const geo = sanitizeStoredPlaceFields({
      land: body.land ?? undefined,
      bundesland: body.bundesland ?? null,
      adresse: body.adresse ?? null,
    })

    const rastplatz = await createRastplatz(db, {
      name: body.name,
      bewertung: body.bewertung as RastplatzBewertung,
      kategorie: body.kategorie as RastplatzKategorie,
      merkmale: body.merkmale ?? [],
      bemerkungen: body.bemerkungen ?? null,
      adresse: geo.adresse ?? null,
      ort: body.ort ?? null,
      land: geo.land ?? body.land ?? null,
      bundesland: geo.bundesland ?? null,
      lat: body.lat,
      lng: body.lng,
      google_place_id: body.google_place_id ?? null,
      entdeckt_urlaub_id: body.entdeckt_urlaub_id ?? null,
      entdeckt_am: body.entdeckt_am ?? null,
    })

    if (!rastplatz) {
      return NextResponse.json({ success: false, error: 'Failed to create rastplatz' }, { status: 500 })
    }
    return NextResponse.json({ success: true, data: rastplatz }, { status: 201 })
  } catch (error: unknown) {
    return serverError(error, 'POST /api/rastplaetze')
  }
}

export async function PUT(request: NextRequest) {
  try {
    const auth = await requireAuth(request)
    if (auth instanceof NextResponse) return auth
    const adminErr = requireAdmin(auth.userContext)
    if (adminErr) return adminErr

    const env = process.env as unknown as CloudflareEnv
    const db = await getDB(env)
    const parsedBody = await parseJsonBody(request, updateSchema)
    if (parsedBody instanceof NextResponse) return parsedBody
    const body = parsedBody.data

    if (!body.id) {
      return NextResponse.json({ success: false, error: 'id is required' }, { status: 400 })
    }

    const geo = sanitizeStoredPlaceFields({
      land: body.land ?? undefined,
      bundesland: body.bundesland,
      adresse: body.adresse,
    })

    const updates: Parameters<typeof updateRastplatz>[2] = {}
    if ('name' in body) updates.name = body.name
    if ('bewertung' in body) updates.bewertung = body.bewertung as RastplatzBewertung | undefined
    if ('kategorie' in body) updates.kategorie = body.kategorie as RastplatzKategorie | undefined
    if ('merkmale' in body) updates.merkmale = body.merkmale
    if ('bemerkungen' in body) updates.bemerkungen = body.bemerkungen
    if ('adresse' in body) updates.adresse = geo.adresse ?? null
    if ('ort' in body) updates.ort = body.ort
    if ('land' in body) updates.land = geo.land ?? body.land ?? null
    if ('bundesland' in body) updates.bundesland = geo.bundesland ?? null
    if ('lat' in body) updates.lat = body.lat
    if ('lng' in body) updates.lng = body.lng
    if ('google_place_id' in body) updates.google_place_id = body.google_place_id
    if ('is_archived' in body) updates.is_archived = body.is_archived

    const updated = await updateRastplatz(db, body.id, updates)

    if (!updated) {
      return NextResponse.json({ success: false, error: 'Failed to update rastplatz' }, { status: 500 })
    }
    return NextResponse.json({ success: true, data: updated })
  } catch (error: unknown) {
    return serverError(error, 'PUT /api/rastplaetze')
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const auth = await requireAuth(request)
    if (auth instanceof NextResponse) return auth
    const adminErr = requireAdmin(auth.userContext)
    if (adminErr) return adminErr

    const env = process.env as unknown as CloudflareEnv
    const db = await getDB(env)
    const { searchParams } = new URL(request.url)
    const id = searchParams.get('id')
    const forceArchive = searchParams.get('forceArchive') === 'true'

    if (!id) {
      return NextResponse.json({ success: false, error: 'id is required' }, { status: 400 })
    }

    const existing = await getRastplatzById(db, id)
    if (!existing) {
      return NextResponse.json({ success: false, error: 'Nicht gefunden' }, { status: 404 })
    }

    if (forceArchive) {
      const ok = await archiveRastplatz(db, id)
      if (!ok) {
        return NextResponse.json({ success: false, error: 'Failed to archive' }, { status: 500 })
      }
      return NextResponse.json({ success: true, archived: true })
    }

    const success = await deleteRastplatz(db, id)
    if (!success) {
      return NextResponse.json({ success: false, error: 'Failed to delete' }, { status: 500 })
    }
    return NextResponse.json({ success: true, archived: false })
  } catch (error: unknown) {
    return serverError(error, 'DELETE /api/rastplaetze')
  }
}
