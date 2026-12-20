import { NextResponse } from 'next/server'
import { getTeamR2 } from '@/lib/db/client'
import { getOptimierungFotoById } from '@/lib/db/optimierungen'
import { requireReadOptimierung } from '@/lib/api-auth'
import { withAuth, apiErrorResponse } from '@/lib/api-handler'

export const GET = withAuth<{ fotoId: string }>(
  async ({ db, env, params, tenant }) => {
    const foto = await getOptimierungFotoById(db, tenant.id, params.fotoId)
    if (!foto?.r2_object_key) {
      return apiErrorResponse(404, 'not_found', 'Foto nicht gefunden')
    }

    const bucket = await getTeamR2(env, tenant.id)
    if (!bucket) {
      return apiErrorResponse(503, 'not_configured', 'R2-Speicher nicht konfiguriert')
    }

    const obj = await bucket.get(foto.r2_object_key)
    if (!obj) {
      return apiErrorResponse(404, 'not_found', 'Datei fehlt')
    }

    const contentType =
      obj.httpMetadata?.contentType || foto.content_type || 'image/jpeg'
    const arr = await obj.arrayBuffer()
    return new NextResponse(arr, {
      status: 200,
      headers: {
        'Content-Type': contentType,
        'Cache-Control': 'private, max-age=604800',
      },
    })
  },
  { modul: 'optimierungen', route: 'GET /api/optimierungen/fotos/[fotoId]/image', permission: requireReadOptimierung }
)
