import { NextRequest, NextResponse } from 'next/server'
import { deleteRoutesForUser } from '@/lib/db/campingplatz-routes'
import { getDB, CloudflareEnv } from '@/lib/db/client'
import { getUserById, updateUserHomeLocation } from '@/lib/db/users'
import { requireAuth } from '@/lib/api-auth'
import { parseJsonBody, serverError, zText } from '@/lib/api-handler'
import { z } from 'zod'
import { zLat, zLng } from '@/lib/api-schemas'

const homeSchema = z.object({
  heimat_adresse: zText(500).nullish(),
  heimatAdresse: zText(500).nullish(),
  lat: zLat.nullish(),
  lng: zLng.nullish(),
})


export async function GET(request: NextRequest) {
  try {
    const auth = await requireAuth(request)
    if (auth instanceof NextResponse) return auth
    const { userContext } = auth
    const env = process.env as unknown as CloudflareEnv
    const db = await getDB(env)

    const user = await getUserById(db, userContext.userId)
    if (!user) {
      return NextResponse.json({ success: false, error: 'User not found' }, { status: 404 })
    }

    return NextResponse.json({
      success: true,
      data: {
        heimat_adresse: user.heimat_adresse ?? null,
        heimat_lat: user.heimat_lat ?? null,
        heimat_lng: user.heimat_lng ?? null,
      },
    })
  } catch (error: unknown) {
    return serverError(error, 'GET /api/profile/home-location')
  }
}

export async function PUT(request: NextRequest) {
  try {
    const auth = await requireAuth(request)
    if (auth instanceof NextResponse) return auth
    const { userContext } = auth
    const env = process.env as unknown as CloudflareEnv
    const db = await getDB(env)

    const parsedBody = await parseJsonBody(request, homeSchema)
    if (parsedBody instanceof NextResponse) return parsedBody
    const body = parsedBody.data

    const heimat_adresse = (body.heimat_adresse ?? body.heimatAdresse ?? '').trim()
    const lat = body.lat ?? null
    const lng = body.lng ?? null

    const success = await updateUserHomeLocation(db, userContext.userId, {
      heimat_adresse: heimat_adresse || null,
      heimat_lat: lat,
      heimat_lng: lng,
    })

    if (!success) {
      return NextResponse.json(
        { success: false, error: 'Failed to update home location' },
        { status: 500 }
      )
    }

    // Routen-Cache des Users invalidieren
    await deleteRoutesForUser(db, userContext.userId)

    return NextResponse.json({ success: true })
  } catch (error: unknown) {
    return serverError(error, 'PUT /api/profile/home-location')
  }
}

