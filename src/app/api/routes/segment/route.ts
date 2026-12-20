import { NextResponse } from 'next/server'
import { getCampingplatzById } from '@/lib/db/campingplaetze'
import { calculateSegmentRouteWithCaching } from '@/lib/routes'
import { legacyNull, withAuth, zOptId, apiErrorResponse } from '@/lib/api-handler'
import { z } from 'zod'

const segmentSchema = z.object({
  fromId: zOptId.nullish().transform(legacyNull),
  toId: zOptId.nullish().transform(legacyNull),
})

export const POST = withAuth(
  async ({ db, body, tenant }) => {
    if (!body.fromId || !body.toId) {
      return apiErrorResponse(400, 'validation', 'fromId und toId sind erforderlich')
    }

    if (body.fromId === body.toId) {
      return NextResponse.json({
        success: true,
        data: { distanceKm: 0, durationMinutes: 0, provider: 'haversine' },
      })
    }

    const [from, to] = await Promise.all([
      getCampingplatzById(db, tenant.id, body.fromId),
      getCampingplatzById(db, tenant.id, body.toId),
    ])
    if (!from || !to) {
      return apiErrorResponse(404, 'not_found', 'Campingplatz nicht gefunden')
    }

    const entry = await calculateSegmentRouteWithCaching({ db, mandantId: tenant.id, from, to })
    if (!entry) {
      return apiErrorResponse(500, 'internal', 'Routenberechnung nicht möglich')
    }

    return NextResponse.json({
      success: true,
      data: {
        distanceKm: entry.distance_km,
        durationMinutes: entry.duration_min,
        provider: entry.provider,
        encodedPolyline: entry.encoded_polyline ?? null,
      },
    })
  },
  { route: 'POST /api/routes/segment', schema: segmentSchema }
)
