import { NextResponse } from 'next/server'
import {
  getCampingplaetze,
  getUrlaubCountByCampingplatzIds,
  createCampingplatz,
  updateCampingplatz,
  deleteCampingplatz,
  archiveCampingplatz,
  getCampingplatzById,
  getCampingplatzFotos,
  createCampingplatzFoto,
  getUrlaubCountForCampingplatz,
} from '@/lib/db/campingplaetze'
import {
  deleteRoutesForCampingplatz,
  getRoutesForUserAndCampingplatzIds,
} from '@/lib/db/campingplatz-routes'
import { getCampingPhotosR2 } from '@/lib/db/client'
import { CampingplatzTyp } from '@/lib/db/types'
import { getUserById } from '@/lib/db/users'
import { runInBackground } from '@/lib/wait-until'
import { researchPlatzplanForCampingplatz, shouldResearchPlatzplan } from '@/lib/platzplan-research'
import { sanitizeStoredPlaceFields } from '@/lib/place-value-normalize'
import { ApiError, legacyNull, withAuth, zOptId, zText } from '@/lib/api-handler'
import { z } from 'zod'
import { zLat, zLng, zTextList } from '@/lib/api-schemas'

const createSchema = z.object({
  name: zText(300).nullish().transform(legacyNull),
  land: zText(100).nullish().transform(legacyNull),
  bundesland: zText(100).nullish(),
  ort: zText(200).nullish().transform(legacyNull),
  webseite: zText(2000).nullish(),
  video_link: zText(2000).nullish(),
  platz_typ: zText(50).nullish().transform(legacyNull),
  pros: zTextList().nullish().transform(legacyNull),
  cons: zTextList().nullish().transform(legacyNull),
  adresse: zText(500).nullish(),
  lat: zLat.nullish(),
  lng: zLng.nullish(),
  photo_name: zText(500).nullish(),
  aufwunschliste: z.boolean().nullish().transform(legacyNull),
  top_favorit: z.boolean().nullish().transform(legacyNull),
  platzplan_url: zText(2000).nullish(),
  platzplan_url_vorlage: zText(2000).nullish(),
  platzplan_hinweis: zText(2000).nullish(),
  google_place_id: zText(300).nullish(),
  telefon: zText(100).nullish(),
  oeffnungszeiten: zText(2000).nullish(),
})

const updateSchema = z.object({
  id: zOptId.nullish().transform(legacyNull),
  is_archived: z.boolean().nullish().transform(legacyNull),
  name: zText(300).nullish().transform(legacyNull),
  land: zText(100).nullish().transform(legacyNull),
  bundesland: zText(100).nullish(),
  ort: zText(200).nullish().transform(legacyNull),
  webseite: zText(2000).nullish(),
  video_link: zText(2000).nullish(),
  platz_typ: zText(50).nullish().transform(legacyNull),
  pros: zTextList().nullish().transform(legacyNull),
  cons: zTextList().nullish().transform(legacyNull),
  adresse: zText(500).nullish(),
  lat: zLat.nullish(),
  lng: zLng.nullish(),
  photo_name: zText(500).nullish(),
  aufwunschliste: z.boolean().nullish().transform(legacyNull),
  top_favorit: z.boolean().nullish().transform(legacyNull),
  platzplan_url: zText(2000).nullish(),
  platzplan_url_vorlage: zText(2000).nullish(),
  platzplan_hinweis: zText(2000).nullish(),
  google_place_id: zText(300).nullish(),
  telefon: zText(100).nullish(),
  oeffnungszeiten: zText(2000).nullish(),
})

const listQuery = z.object({ includeArchived: z.string().optional() })
const deleteQuery = z.object({ id: zOptId.optional(), forceArchive: z.string().optional() })

export const GET = withAuth(
  async ({ db, query, userContext, tenant }) => {
    const includeArchived = query.includeArchived === 'true'

    const campingplaetze = await getCampingplaetze(db, tenant.id, { includeArchived })
    const ids = campingplaetze.map((c) => c.id)
    const counts = await getUrlaubCountByCampingplatzIds(db, tenant.id, ids)

    const user = await getUserById(db, userContext.userId)
    const routesByCp =
      user?.heimat_lat != null &&
      user?.heimat_lng != null &&
      ids.length > 0
        ? await getRoutesForUserAndCampingplatzIds(db, userContext.userId, ids)
        : new Map()

    const data = campingplaetze.map((c) => {
      const cached = routesByCp.get(c.id)
      const route_from_home =
        cached != null
          ? {
              distanceKm: cached.distance_km,
              durationMinutes: cached.duration_min,
              provider: cached.provider,
            }
          : undefined
      return {
        ...c,
        urlaube_zuordnungen: counts[c.id] ?? 0,
        ...(route_from_home ? { route_from_home } : {}),
      }
    })
    return NextResponse.json({ success: true, data })
  },
  { route: 'GET /api/campingplaetze', query: listQuery }
)

export const POST = withAuth(
  async ({ db, env, body, tenant }) => {
    if (!body.name || !body.land || !body.ort || !body.platz_typ) {
      return NextResponse.json(
        { success: false, error: 'name, land, ort und platz_typ sind erforderlich' },
        { status: 400 }
      )
    }

    const geo = sanitizeStoredPlaceFields({
      land: body.land,
      bundesland: body.bundesland ?? null,
      adresse: body.adresse ?? null,
      oeffnungszeiten: body.oeffnungszeiten ?? null,
    })

    const campingplatz = await createCampingplatz(db, tenant.id, {
      name: body.name,
      land: geo.land || body.land,
      bundesland: geo.bundesland ?? null,
      ort: body.ort,
      webseite: body.webseite ?? null,
      video_link: body.video_link ?? null,
      platz_typ: body.platz_typ as CampingplatzTyp,
      pros: body.pros ?? [],
      cons: body.cons ?? [],
      adresse: geo.adresse ?? null,
      lat: body.lat ?? null,
      lng: body.lng ?? null,
      photo_name: body.photo_name ?? null,
      aufwunschliste: body.aufwunschliste,
      top_favorit: body.top_favorit,
      google_place_id: body.google_place_id ?? null,
      telefon: body.telefon ?? null,
      oeffnungszeiten: geo.oeffnungszeiten ?? null,
      platzplan_url: body.platzplan_url ?? null,
      platzplan_url_vorlage: body.platzplan_url_vorlage ?? null,
      platzplan_hinweis: body.platzplan_hinweis ?? null,
    })

    if (!campingplatz) {
      return NextResponse.json(
        { success: false, error: 'Failed to create campingplatz' },
        { status: 500 }
      )
    }

    if (
      body.photo_name &&
      String(body.photo_name).startsWith('places/') &&
      (await getCampingplatzFotos(db, tenant.id, campingplatz.id)).length === 0
    ) {
      await createCampingplatzFoto(db, tenant.id, {
        campingplatz_id: campingplatz.id,
        source: 'google',
        google_photo_name: String(body.photo_name),
        setAsCover: true,
      })
    }

    const withJoin = await getCampingplatzById(db, tenant.id, campingplatz.id)
    const cp = withJoin ?? campingplatz
    if (shouldResearchPlatzplan(cp)) {
      await runInBackground(
        researchPlatzplanForCampingplatz(db, tenant.id, cp.id, {
          apiKey: env.OPENROUTER_API_KEY?.trim() ?? null,
        })
      )
    }
    const urlaube_zuordnungen = await getUrlaubCountForCampingplatz(db, tenant.id, cp.id)
    return NextResponse.json({ success: true, data: { ...cp, urlaube_zuordnungen } }, { status: 201 })
  },
  { route: 'POST /api/campingplaetze', role: 'admin', schema: createSchema }
)

export const PUT = withAuth(
  async ({ db, env, body, tenant }) => {
    if (!body.id) {
      return NextResponse.json({ success: false, error: 'id is required' }, { status: 400 })
    }

    const before = await getCampingplatzById(db, tenant.id, body.id)
    const updates: Parameters<typeof updateCampingplatz>[3] = {}
    const geo = sanitizeStoredPlaceFields({
      land: body.land,
      bundesland: body.bundesland,
      adresse: body.adresse,
      oeffnungszeiten: body.oeffnungszeiten,
    })
    if ('name' in body) updates.name = body.name
    if ('land' in body) updates.land = geo.land || body.land
    if ('bundesland' in body) updates.bundesland = geo.bundesland ?? null
    if ('ort' in body) updates.ort = body.ort
    if ('webseite' in body) updates.webseite = body.webseite ?? null
    if ('video_link' in body) updates.video_link = body.video_link ?? null
    if ('platz_typ' in body && body.platz_typ) {
      updates.platz_typ = body.platz_typ as CampingplatzTyp
    }
    if ('pros' in body) updates.pros = body.pros
    if ('cons' in body) updates.cons = body.cons
    if ('adresse' in body) updates.adresse = geo.adresse ?? null
    if ('lat' in body) updates.lat = body.lat ?? null
    if ('lng' in body) updates.lng = body.lng ?? null
    if ('photo_name' in body) updates.photo_name = body.photo_name ?? null
    if ('is_archived' in body) updates.is_archived = body.is_archived
    if ('aufwunschliste' in body) updates.aufwunschliste = body.aufwunschliste
    if ('top_favorit' in body) updates.top_favorit = body.top_favorit
    if ('platzplan_url' in body) updates.platzplan_url = body.platzplan_url ?? null
    if ('platzplan_url_vorlage' in body) {
      updates.platzplan_url_vorlage = body.platzplan_url_vorlage ?? null
    }
    if ('platzplan_hinweis' in body) updates.platzplan_hinweis = body.platzplan_hinweis ?? null
    if ('google_place_id' in body) updates.google_place_id = body.google_place_id ?? null
    if ('telefon' in body) updates.telefon = body.telefon ?? null
    if ('oeffnungszeiten' in body) updates.oeffnungszeiten = geo.oeffnungszeiten ?? null

    // Fremde oder unbekannte Plätze wie unbekannt
    const updated = await updateCampingplatz(db, tenant.id, body.id, updates)
    if (!updated) throw new ApiError(404, 'not_found', 'Campingplatz nicht gefunden')

    const coordsChanged =
      before &&
      (before.lat !== updated.lat ||
        before.lng !== updated.lng ||
        before.adresse !== updated.adresse)

    if (coordsChanged) {
      await deleteRoutesForCampingplatz(db, updated.id)
    }

    if (
      body.photo_name &&
      String(body.photo_name).startsWith('places/') &&
      (await getCampingplatzFotos(db, tenant.id, updated.id)).length === 0
    ) {
      await createCampingplatzFoto(db, tenant.id, {
        campingplatz_id: updated.id,
        source: 'google',
        google_photo_name: String(body.photo_name),
        setAsCover: true,
      })
    }

    const withJoin = await getCampingplatzById(db, tenant.id, updated.id)
    const cp = withJoin ?? updated
    if (shouldResearchPlatzplan(cp)) {
      await runInBackground(
        researchPlatzplanForCampingplatz(db, tenant.id, cp.id, {
          apiKey: env.OPENROUTER_API_KEY?.trim() ?? null,
        })
      )
    }
    const urlaube_zuordnungen = await getUrlaubCountForCampingplatz(db, tenant.id, cp.id)
    return NextResponse.json({ success: true, data: { ...cp, urlaube_zuordnungen } })
  },
  { route: 'PUT /api/campingplaetze', role: 'admin', schema: updateSchema }
)

export const DELETE = withAuth(
  async ({ db, env, query, tenant }) => {
    const id = query.id
    const forceArchive = query.forceArchive === 'true'

    if (!id) {
      return NextResponse.json({ success: false, error: 'id is required' }, { status: 400 })
    }

    const refCountResult = await db
      .prepare(
        'SELECT COUNT(*) as c FROM urlaub_campingplaetze WHERE campingplatz_id = ? AND mandant_id = ?'
      )
      .bind(id, tenant.id)
      .first<{ c: number }>()
    const refCount = refCountResult?.c ?? 0

    if (refCount > 0 && !forceArchive) {
      return NextResponse.json(
        {
          success: false,
          requireArchive: true,
          error:
            'Campingplatz ist bereits mit Urlaubsreisen verknüpft und kann nicht direkt gelöscht werden.',
        },
        { status: 409 }
      )
    }

    if (refCount > 0 && forceArchive) {
      const ok = await archiveCampingplatz(db, tenant.id, id)
      if (!ok) throw new ApiError(404, 'not_found', 'Campingplatz nicht gefunden')
      return NextResponse.json({ success: true, archived: true })
    }

    const r2Keys = await db
      .prepare(
        `SELECT r2_object_key FROM campingplatz_fotos
         WHERE campingplatz_id = ? AND mandant_id = ? AND r2_object_key IS NOT NULL`
      )
      .bind(id, tenant.id)
      .all<{ r2_object_key: string }>()
    const bucket = await getCampingPhotosR2(env)
    if (bucket && r2Keys.results?.length) {
      for (const row of r2Keys.results) {
        if (row.r2_object_key) await bucket.delete(row.r2_object_key)
      }
    }

    // Fremde oder unbekannte Plätze: nichts gelöscht → 404
    const success = await deleteCampingplatz(db, tenant.id, id)
    if (!success) throw new ApiError(404, 'not_found', 'Campingplatz nicht gefunden')

    await deleteRoutesForCampingplatz(db, id)

    return NextResponse.json({ success: true, archived: false })
  },
  { route: 'DELETE /api/campingplaetze', role: 'admin', query: deleteQuery }
)

