import { NextResponse } from 'next/server'
import { getCampingPhotosR2 } from '@/lib/db/client'
import { getWohnwagenKatalogById } from '@/lib/wohnwagen-katalog-db'
import { withAuth, apiErrorResponse } from '@/lib/api-handler'

/** GET /api/transport-vehicles/katalog/[id]/image */
export const GET = withAuth<{ id: string }>(
  async ({ db, env, params }) => {
    const { id } = params
    if (!id) {
      return apiErrorResponse(400, 'validation', 'Fehlende ID')
    }

    const entry = await getWohnwagenKatalogById(db, id)
    if (!entry?.r2_object_key) {
      return apiErrorResponse(404, 'not_found', 'Kein Grundriss-Bild')
    }

    const bucket = await getCampingPhotosR2(env)
    if (!bucket) {
      return apiErrorResponse(503, 'not_configured', 'R2 nicht verfügbar')
    }

    const obj = await bucket.get(entry.r2_object_key)
    if (!obj) {
      return apiErrorResponse(404, 'not_found', 'Datei fehlt')
    }

    const contentType =
      obj.httpMetadata?.contentType || entry.content_type || 'image/webp'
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
  { route: 'GET /api/transport-vehicles/katalog/[id]/image' }
)
