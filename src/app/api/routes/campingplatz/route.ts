import { NextResponse } from 'next/server'
import { getCampingplatzById } from '@/lib/db/campingplaetze'
import { getUserById } from '@/lib/db/users'
import { calculateRouteWithCaching } from '@/lib/routes'
import { legacyNull, withAuth, zOptId, apiErrorResponse } from '@/lib/api-handler'
import { z } from 'zod'

const routeSchema = z.object({ campingplatzId: zOptId.nullish().transform(legacyNull) })

export const POST = withAuth(
  async ({ db, body, userContext, tenant }) => {
    if (!body.campingplatzId) {
      return apiErrorResponse(400, 'validation', 'campingplatzId is required')
    }

    const user = await getUserById(db, userContext.userId)
    if (!user || user.heimat_lat == null || user.heimat_lng == null) {
      return apiErrorResponse(400, 'validation', 'Keine gültige Heimatadresse mit Koordinaten hinterlegt. Bitte im Profil eine Heimatadresse setzen.')
    }

    const campingplatz = await getCampingplatzById(db, tenant.id, body.campingplatzId)
    if (!campingplatz) {
      return apiErrorResponse(404, 'not_found', 'Campingplatz nicht gefunden')
    }

    const entry = await calculateRouteWithCaching({
      db,
      mandantId: tenant.id,
      userId: userContext.userId,
      campingplatz,
      userLat: user.heimat_lat ?? 0,
      userLng: user.heimat_lng ?? 0,
    })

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
        returnEncodedPolyline: entry.return_encoded_polyline ?? null,
      },
    })
  },
  { route: 'POST /api/routes/campingplatz', schema: routeSchema }
)
