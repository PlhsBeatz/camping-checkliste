import { NextResponse } from 'next/server'
import { fetchPlacePhotosForPicker } from '@/lib/google-place-photos-merge'
import { withAuth, zText } from '@/lib/api-handler'
import { z } from 'zod'

const photosQuery = z.object({ placeId: zText(300).optional() })

/**
 * Liefert die Foto-Referenzen für eine Google-Place-ID (Places API New, dedupliziert).
 * Google liefert höchstens 10 Fotos pro Place-Details-Antwort.
 */
export const GET = withAuth(
  async ({ query, tenant }) => {
    const placeId = query.placeId
    if (!placeId) {
      return NextResponse.json({ success: false, error: 'placeId ist erforderlich' }, { status: 400 })
    }

    const apiKey = process.env.GOOGLE_MAPS_API_KEY
    if (!apiKey) {
      return NextResponse.json(
        { success: false, error: 'GOOGLE_MAPS_API_KEY is not configured' },
        { status: 500 }
      )
    }

    const photos = await fetchPlacePhotosForPicker(placeId, apiKey, tenant.id)
    return NextResponse.json({ success: true, data: { photos } })
  },
  { route: 'GET /api/google-place-photos', query: photosQuery, role: 'admin' }
)
