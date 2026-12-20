import { NextResponse } from 'next/server'
import { getCampingPhotosR2 } from '@/lib/db/client'
import { getTransportVehicleById } from '@/lib/db/transport'
import { withAuth, apiErrorResponse } from '@/lib/api-handler'

/** GET /api/transport-vehicles/[id]/grundriss-image */
export const GET = withAuth<{ id: string }>(
  async ({ db, env, params, tenant }) => {
    const { id } = params
    if (!id) {
      return apiErrorResponse(400, 'validation', 'Fehlende ID')
    }

    const vehicle = await getTransportVehicleById(db, tenant.id, id)
    if (!vehicle?.grundriss_bild_r2_key) {
      return apiErrorResponse(404, 'not_found', 'Kein Grundriss-Bild')
    }

    const bucket = await getCampingPhotosR2(env)
    if (!bucket) {
      return apiErrorResponse(503, 'not_configured', 'R2 nicht verfügbar')
    }

    const obj = await bucket.get(vehicle.grundriss_bild_r2_key)
    if (!obj) {
      return apiErrorResponse(404, 'not_found', 'Datei fehlt')
    }

    const contentType =
      obj.httpMetadata?.contentType ||
      vehicle.grundriss_bild_content_type ||
      'image/webp'
    const arr = await obj.arrayBuffer()
    return new NextResponse(arr, {
      status: 200,
      headers: {
        'Content-Type': contentType,
        // Nach Bildwechsel sonst oft noch das alte Bild aus dem Browser-Cache
        'Cache-Control': 'private, no-store',
      },
    })
  },
  { route: 'GET /api/transport-vehicles/[id]/grundriss-image' }
)
