import { NextRequest, NextResponse } from 'next/server'
import { CloudflareEnv, getDB, getCampingPhotosR2 } from '@/lib/db/client'
import { getOptimierungFotoById } from '@/lib/db/optimierungen'
import { requireAuth, requireReadOptimierung } from '@/lib/api-auth'
import { serverError } from '@/lib/api-handler'

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ fotoId: string }> }
) {
  try {
    const auth = await requireAuth(request)
    if (auth instanceof NextResponse) return auth
    const readErr = requireReadOptimierung(auth.userContext)
    if (readErr) return readErr

    const { fotoId } = await context.params
    if (!fotoId) {
      return NextResponse.json({ error: 'Fehlende Foto-ID' }, { status: 400 })
    }

    const env = process.env as unknown as CloudflareEnv
    const db = await getDB(env)
    const foto = await getOptimierungFotoById(db, fotoId)
    if (!foto?.r2_object_key) {
      return NextResponse.json({ error: 'Foto nicht gefunden' }, { status: 404 })
    }

    const bucket = await getCampingPhotosR2(env)
    if (!bucket) {
      return NextResponse.json({ error: 'R2-Speicher nicht konfiguriert' }, { status: 503 })
    }

    const obj = await bucket.get(foto.r2_object_key)
    if (!obj) {
      return NextResponse.json({ error: 'Datei fehlt' }, { status: 404 })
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
  } catch (error: unknown) {
    return serverError(error, 'GET /api/optimierungen/fotos/[fotoId]/image')
  }
}
