import { NextResponse } from 'next/server'
import type { D1Database } from '@cloudflare/workers-types'
import { getCampingPhotosR2 } from '@/lib/db/client'
import { buildPlacesPhotoMediaUrl } from '@/lib/places-photo'
import { withAuth } from '@/lib/api-handler'
import { z } from 'zod'
import { googleFetch } from '@/lib/google-api-fetch'

/** Ungültige Breite → Standard 800 (vorher wurde NaN an die Bildverarbeitung gereicht) */
const imageQuery = z.object({
  maxWidthPx: z.coerce.number().int().min(1).max(1600).catch(800).default(800),
})

/** Nur Fotos des aktiven Teams; fremde wie unbekannt (404) */
async function getFotoRow(db: D1Database, mandantId: string, fotoId: string) {
  return db
    .prepare(
      `SELECT id, campingplatz_id, r2_object_key, google_photo_name, content_type
       FROM campingplatz_fotos WHERE id = ? AND mandant_id = ?`
    )
    .bind(fotoId, mandantId)
    .first<{
      id: string
      campingplatz_id: string
      r2_object_key: string | null
      google_photo_name: string | null
      content_type: string | null
    }>()
}

export const GET = withAuth<{ fotoId: string }, undefined, typeof imageQuery>(
  async ({ db, env, params, query, tenant }) => {
    const { fotoId } = params
    if (!fotoId) {
      return NextResponse.json({ error: 'Fehlende Foto-ID' }, { status: 400 })
    }

    const row = await getFotoRow(db, tenant.id, fotoId)
    if (!row) {
      return NextResponse.json({ error: 'Foto nicht gefunden' }, { status: 404 })
    }

    const { maxWidthPx } = query

    const bucket = await getCampingPhotosR2(env)
    if (row.r2_object_key && bucket) {
      const obj = await bucket.get(row.r2_object_key)
      if (!obj) {
        return NextResponse.json({ error: 'Datei fehlt' }, { status: 404 })
      }
      const contentType = obj.httpMetadata?.contentType || row.content_type || 'image/jpeg'
      const arr = await obj.arrayBuffer()
      return new NextResponse(arr, {
        status: 200,
        headers: {
          'Content-Type': contentType,
          'Cache-Control': 'public, max-age=604800, s-maxage=604800',
        },
      })
    }

    const googleName = row.google_photo_name
    if (!googleName || !googleName.startsWith('places/')) {
      return NextResponse.json({ error: 'Keine Bilddaten' }, { status: 404 })
    }

    const apiKey = env.GOOGLE_MAPS_API_KEY
    if (!apiKey) {
      return NextResponse.json({ error: 'Google API nicht konfiguriert' }, { status: 503 })
    }

    const googleUrl = buildPlacesPhotoMediaUrl(googleName, maxWidthPx, apiKey)
    const upstream = await googleFetch('places_photo', tenant.id, googleUrl, { redirect: 'follow', headers: { Accept: 'image/*' } })
    if (!upstream.ok) {
      return NextResponse.json({ error: `Upstream ${upstream.status}` }, { status: 502 })
    }
    const contentType = upstream.headers.get('content-type') || 'image/jpeg'
    const buf = await upstream.arrayBuffer()
    return new NextResponse(buf, {
      status: 200,
      headers: {
        'Content-Type': contentType,
        'Cache-Control': 'public, max-age=86400, s-maxage=86400',
      },
    })
  },
  { route: 'GET /api/campingplaetze/fotos/[fotoId]/image', query: imageQuery }
)
