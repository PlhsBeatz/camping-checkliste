import { NextResponse } from 'next/server'
import { getTeamR2 } from '@/lib/db/client'
import {
  getOptimierungById,
  getOptimierungFotos,
  createOptimierungFoto,
  updateOptimierungFotoR2,
  buildOptimierungFotoObjectKey,
} from '@/lib/db/optimierungen'
import { requireWriteOptimierung, requireReadOptimierung } from '@/lib/api-auth'
import { optimizeCampingPhotoToWebp } from '@/lib/camping-photo-optimize'
import { withAuth, apiErrorResponse } from '@/lib/api-handler'

const UPLOAD_MAX_BYTES = 32 * 1024 * 1024
const ALLOWED_UPLOAD_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp'])

export const GET = withAuth<{ id: string }>(
  async ({ db, params, tenant }) => {
    const { id } = params
    const opt = await getOptimierungById(db, tenant.id, id)
    if (!opt) {
      return apiErrorResponse(404, 'not_found', 'Nicht gefunden')
    }

    const fotos = await getOptimierungFotos(db, tenant.id, id)
    return NextResponse.json({ success: true, data: fotos })
  },
  { modul: 'optimierungen', route: 'GET /api/optimierungen/[id]/fotos', permission: requireReadOptimierung }
)

/** Upload als multipart/form-data – daher ohne Body-Schema */
export const POST = withAuth<{ id: string }>(
  async ({ db, env, request, params, tenant }) => {
    const { id: optimierungId } = params
    const opt = await getOptimierungById(db, tenant.id, optimierungId)
    if (!opt) {
      return apiErrorResponse(404, 'not_found', 'Nicht gefunden')
    }

    const bucket = await getTeamR2(env, tenant.id)
    if (!bucket) {
      return apiErrorResponse(503, 'not_configured', 'R2-Speicher nicht konfiguriert')
    }

    const contentType = request.headers.get('content-type') || ''
    if (!contentType.includes('multipart/form-data')) {
      return apiErrorResponse(400, 'validation', 'multipart/form-data erwartet')
    }

    const form = await request.formData()
    const file = form.get('file')
    if (!file || !(file instanceof File)) {
      return apiErrorResponse(400, 'validation', 'Datei fehlt')
    }
    if (file.size > UPLOAD_MAX_BYTES) {
      return apiErrorResponse(400, 'payload_too_large', 'Datei zu groß (max. 32 MB). Bitte kleineres Bild wählen.')
    }
    const mime = file.type || 'image/jpeg'
    if (!ALLOWED_UPLOAD_TYPES.has(mime)) {
      return apiErrorResponse(400, 'unsupported_media_type', 'Nur JPEG, PNG oder WebP erlaubt')
    }

    const buf = new Uint8Array(await file.arrayBuffer())
    const optimized = await optimizeCampingPhotoToWebp(buf, mime)
    const outBytes = optimized.ok ? optimized.data : buf
    const outMime: string = optimized.ok ? 'image/webp' : mime

    const created = await createOptimierungFoto(db, tenant.id, {
      optimierung_id: optimierungId,
      content_type: outMime,
    })
    if (!created?.id) {
      return apiErrorResponse(500, 'internal', 'Foto konnte nicht angelegt werden')
    }

    const objectKey = buildOptimierungFotoObjectKey(tenant.id, optimierungId, created.id, outMime)
    await bucket.put(objectKey, outBytes, { httpMetadata: { contentType: outMime } })
    const updated = await updateOptimierungFotoR2(db, tenant.id, created.id, objectKey, outMime)
    return NextResponse.json({ success: true, data: updated }, { status: 201 })
  },
  { modul: 'optimierungen', route: 'POST /api/optimierungen/[id]/fotos', permission: requireWriteOptimierung }
)
