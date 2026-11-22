import { NextRequest, NextResponse } from 'next/server'
import { getCampingplatzById } from '@/lib/db/campingplaetze'
import { CloudflareEnv, getDB } from '@/lib/db/client'
import { getUserById } from '@/lib/db/users'
import { requireAuth } from '@/lib/api-auth'
import { calculateRouteWithCaching } from '@/lib/routes'
import { legacyNull, parseJsonBody, serverError, zOptId } from '@/lib/api-handler'
import { z } from 'zod'

const routeSchema = z.object({ campingplatzId: zOptId.nullish().transform(legacyNull) })


export async function POST(request: NextRequest) {
  try {
    const auth = await requireAuth(request)
    if (auth instanceof NextResponse) return auth
    const { userContext } = auth
    const env = process.env as unknown as CloudflareEnv
    const db = await getDB(env)

    const parsedBody = await parseJsonBody(request, routeSchema)
    if (parsedBody instanceof NextResponse) return parsedBody
    const body = parsedBody.data
    if (!body.campingplatzId) {
      return NextResponse.json(
        { success: false, error: 'campingplatzId is required' },
        { status: 400 }
      )
    }

    const user = await getUserById(db, userContext.userId)
    if (!user || user.heimat_lat == null || user.heimat_lng == null) {
      return NextResponse.json(
        {
          success: false,
          error:
            'Keine gültige Heimatadresse mit Koordinaten hinterlegt. Bitte im Profil eine Heimatadresse setzen.',
        },
        { status: 400 }
      )
    }

    const campingplatz = await getCampingplatzById(db, body.campingplatzId)
    if (!campingplatz) {
      return NextResponse.json(
        { success: false, error: 'Campingplatz nicht gefunden' },
        { status: 404 }
      )
    }

    const entry = await calculateRouteWithCaching({
      db,
      userId: userContext.userId,
      campingplatz,
      userLat: user.heimat_lat ?? 0,
      userLng: user.heimat_lng ?? 0,
    })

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
        returnEncodedPolyline: entry.return_encoded_polyline ?? null,
      },
    })
  } catch (error: unknown) {
    return serverError(error, 'POST /api/routes/campingplatz')
  }
}

