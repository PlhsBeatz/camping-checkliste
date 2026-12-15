import { NextResponse } from 'next/server'
import { getCampingplatzById } from '@/lib/db/campingplaetze'
import { calculateSegmentRouteWithCaching } from '@/lib/routes'
import { legacyNull, withAuth, zOptId } from '@/lib/api-handler'
import { z } from 'zod'

const segmentSchema = z.object({
  fromId: zOptId.nullish().transform(legacyNull),
  toId: zOptId.nullish().transform(legacyNull),
})

export const POST = withAuth(
  async ({ db, body, tenant }) => {
    if (!body.fromId || !body.toId) {
      return NextResponse.json(
        { success: false, error: 'fromId und toId sind erforderlich' },
        { status: 400 }
      )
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
      return NextResponse.json(
        { success: false, error: 'Campingplatz nicht gefunden' },
        { status: 404 }
      )
    }

    const entry = await calculateSegmentRouteWithCaching({ db, mandantId: tenant.id, from, to })
    if (!entry) {
      return NextResponse.json(
        { success: false, error: 'Routenberechnung nicht möglich' },
        { status: 500 }
      )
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
