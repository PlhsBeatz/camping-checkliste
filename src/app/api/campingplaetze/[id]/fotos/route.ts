import { NextRequest, NextResponse } from 'next/server'
import {
  getCampingplatzById,
  getCampingplatzFotos,
  createCampingplatzFoto,
  updateCampingplatzFotoR2,
} from '@/lib/db/campingplaetze'
import { CloudflareEnv, getDB, getCampingPhotosR2 } from '@/lib/db/client'
import { requireAuth, requireAdmin } from '@/lib/api-auth'
import {
  buildCampingplatzFotoObjectKey,
  fetchGooglePlacePhotoBytes,
} from '@/lib/campingplatz-foto-import'
import { optimizeCampingPhotoToWebp } from '@/lib/camping-photo-optimize'
import { legacyNull, parseJsonBody, serverError, zText } from '@/lib/api-handler'
import { z } from 'zod'
import { zTextList } from '@/lib/api-schemas'

const fotoPostSchema = z.object({
  google_photo_name: zText(1000).nullish().transform(legacyNull),
  google_attributions: zTextList(20, 500).nullish().transform(legacyNull),
  importToR2: z.boolean().nullish().transform(legacyNull),
  setAsCover: z.boolean().nullish().transform(legacyNull),
})


/** Nach clientseitiger Kompression i. d. R. deutlich kleiner; großzügiges Limit für Roh-Uploads (z. B. Mobilfotos). */
const UPLOAD_MAX_BYTES = 32 * 1024 * 1024
const ALLOWED_UPLOAD_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp'])

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireAuth(request)
    if (auth instanceof NextResponse) return auth

    const { id } = await context.params
    if (!id) {
      return NextResponse.json({ success: false, error: 'Fehlende ID' }, { status: 400 })
    }

    const env = process.env as unknown as CloudflareEnv
    const db = await getDB(env)
    const cp = await getCampingplatzById(db, id)
    if (!cp) {
      return NextResponse.json({ success: false, error: 'Nicht gefunden' }, { status: 404 })
    }

    const fotos = await getCampingplatzFotos(db, id)
    return NextResponse.json({ success: true, data: fotos })
  } catch (error: unknown) {
    return serverError(error, 'GET /api/campingplaetze/[id]/fotos')
  }
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireAuth(request)
    if (auth instanceof NextResponse) return auth
    const adminErr = requireAdmin(auth.userContext)
    if (adminErr) return adminErr

    const { id: campingplatzId } = await context.params
    if (!campingplatzId) {
      return NextResponse.json({ success: false, error: 'Fehlende ID' }, { status: 400 })
    }

    const env = process.env as unknown as CloudflareEnv
    const db = await getDB(env)
    const cp = await getCampingplatzById(db, campingplatzId)
    if (!cp) {
      return NextResponse.json({ success: false, error: 'Nicht gefunden' }, { status: 404 })
    }

    const contentType = request.headers.get('content-type') || ''
    const bucket = await getCampingPhotosR2(env)
    const googleKey = env.GOOGLE_MAPS_API_KEY

    if (contentType.includes('multipart/form-data')) {
      if (!bucket) {
        return NextResponse.json(
          { success: false, error: 'R2-Speicher nicht konfiguriert' },
          { status: 503 }
        )
      }
      const form = await request.formData()
      const file = form.get('file')
      if (!file || !(file instanceof File)) {
        return NextResponse.json({ success: false, error: 'Datei fehlt' }, { status: 400 })
      }
      if (file.size > UPLOAD_MAX_BYTES) {
        return NextResponse.json(
          { success: false, error: 'Datei zu groß (max. 32 MB). Bitte kleineres Bild wählen.' },
          { status: 400 }
        )
      }
      const mime = file.type || 'image/jpeg'
      if (!ALLOWED_UPLOAD_TYPES.has(mime)) {
        return NextResponse.json(
          { success: false, error: 'Nur JPEG, PNG oder WebP erlaubt' },
          { status: 400 }
        )
      }
      const setAsCover = form.get('setAsCover') === 'true' || form.get('setAsCover') === '1'
      const buf = new Uint8Array(await file.arrayBuffer())
      const optimized = await optimizeCampingPhotoToWebp(buf, mime)
      const outBytes = optimized.ok ? optimized.data : buf
      const outMime: string = optimized.ok ? 'image/webp' : mime
      const created = await createCampingplatzFoto(db, {
        campingplatz_id: campingplatzId,
        source: 'upload',
        content_type: outMime,
        setAsCover,
      })
      if (!created?.id) {
        return NextResponse.json({ success: false, error: 'Foto konnte nicht angelegt werden' }, { status: 500 })
      }
      const objectKey = buildCampingplatzFotoObjectKey(campingplatzId, created.id, outMime)
      await bucket.put(objectKey, outBytes, { httpMetadata: { contentType: outMime } })
      const updated = await updateCampingplatzFotoR2(db, created.id, objectKey, outMime)
      return NextResponse.json({ success: true, data: updated }, { status: 201 })
    }

    const parsedBody = await parseJsonBody(request, fotoPostSchema)
    if (parsedBody instanceof NextResponse) return parsedBody
    const body = parsedBody.data
    const name = body.google_photo_name?.trim()
    if (!name || !name.startsWith('places/')) {
      return NextResponse.json(
        { success: false, error: 'google_photo_name (places/…) erforderlich' },
        { status: 400 }
      )
    }

    const importToR2 = body.importToR2 !== false
    const foto = await createCampingplatzFoto(db, {
      campingplatz_id: campingplatzId,
      source: 'google',
      google_photo_name: name,
      google_attributions: body.google_attributions ?? null,
      setAsCover: body.setAsCover === true,
    })
    if (!foto) {
      return NextResponse.json({ success: false, error: 'Foto konnte nicht angelegt werden' }, { status: 500 })
    }

    if (importToR2 && bucket && googleKey) {
      const fetched = await fetchGooglePlacePhotoBytes({ apiKey: googleKey, googlePhotoName: name })
      if (fetched) {
        const optimized = await optimizeCampingPhotoToWebp(fetched.data, fetched.contentType)
        const outBytes = optimized.ok ? optimized.data : fetched.data
        const outMime: string = optimized.ok ? 'image/webp' : fetched.contentType
        const objectKey = buildCampingplatzFotoObjectKey(campingplatzId, foto.id, outMime)
        await bucket.put(objectKey, outBytes, {
          httpMetadata: { contentType: outMime },
        })
        const updated = await updateCampingplatzFotoR2(db, foto.id, objectKey, outMime)
        return NextResponse.json({ success: true, data: updated }, { status: 201 })
      }
    }

    return NextResponse.json({ success: true, data: foto }, { status: 201 })
  } catch (error: unknown) {
    return serverError(error, 'POST /api/campingplaetze/[id]/fotos')
  }
}
