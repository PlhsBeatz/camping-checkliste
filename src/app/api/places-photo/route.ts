import { NextResponse } from 'next/server'
import { buildPlacesPhotoMediaUrl } from '@/lib/places-photo'
import { withAuth } from '@/lib/api-handler'
import { z } from 'zod'
import { googleFetch } from '@/lib/google-api-fetch'

const MAX_WIDTH = 1600
const DEFAULT_WIDTH = 400

const photoQuery = z.object({
  name: z.string().max(1000).optional(),
  maxWidthPx: z.string().max(10).optional(),
})

export const GET = withAuth(
  async ({ env, query, tenant }) => {
    const name = query.name?.trim()
    if (!name || !name.startsWith('places/')) {
      return NextResponse.json({ error: 'Ungültiger Foto-Name' }, { status: 400 })
    }

    let maxWidthPx = Number(query.maxWidthPx || DEFAULT_WIDTH)
    if (!Number.isFinite(maxWidthPx) || maxWidthPx < 1) maxWidthPx = DEFAULT_WIDTH
    maxWidthPx = Math.min(Math.round(maxWidthPx), MAX_WIDTH)

    const apiKey = env.GOOGLE_MAPS_API_KEY
    if (!apiKey) {
      return NextResponse.json(
        { error: 'Google Maps API-Key nicht konfiguriert' },
        { status: 503 }
      )
    }

    const googleUrl = buildPlacesPhotoMediaUrl(name, maxWidthPx, apiKey)
    const upstream = await googleFetch('places_photo', tenant.id, googleUrl, {
      redirect: 'follow',
      headers: { Accept: 'image/*' },
    })

    if (!upstream.ok) {
      return NextResponse.json(
        { error: `Google Places Foto: ${upstream.status}` },
        { status: upstream.status === 404 ? 404 : 502 }
      )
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
  { route: 'GET /api/places-photo', query: photoQuery }
)
