import { NextRequest, NextResponse } from 'next/server'
import {
  getCampingplatzById,
  deleteCampingplatzFoto,
  setCampingplatzCoverFoto,
} from '@/lib/db/campingplaetze'
import { CloudflareEnv, getDB, getCampingPhotosR2 } from '@/lib/db/client'
import { requireAuth, requireAdmin } from '@/lib/api-auth'
import { legacyNull, parseJsonBody, serverError } from '@/lib/api-handler'
import { z } from 'zod'

const fotoSchema = z.object({ setCover: z.boolean().nullish().transform(legacyNull) })


export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ id: string; fotoId: string }> }
) {
  try {
    const auth = await requireAuth(request)
    if (auth instanceof NextResponse) return auth
    const adminErr = requireAdmin(auth.userContext)
    if (adminErr) return adminErr

    const { id: campingplatzId, fotoId } = await context.params
    if (!campingplatzId || !fotoId) {
      return NextResponse.json({ success: false, error: 'Fehlende Parameter' }, { status: 400 })
    }

    const env = process.env as unknown as CloudflareEnv
    const db = await getDB(env)
    const cp = await getCampingplatzById(db, campingplatzId)
    if (!cp) {
      return NextResponse.json({ success: false, error: 'Nicht gefunden' }, { status: 404 })
    }

    const { deleted, r2_object_key } = await deleteCampingplatzFoto(db, campingplatzId, fotoId)
    if (!deleted) {
      return NextResponse.json({ success: false, error: 'Foto nicht gefunden' }, { status: 404 })
    }

    if (r2_object_key) {
      const bucket = await getCampingPhotosR2(env)
      if (bucket) {
        await bucket.delete(r2_object_key)
      }
    }

    return NextResponse.json({ success: true })
  } catch (error: unknown) {
    return serverError(error, 'DELETE /api/campingplaetze/[id]/fotos/[fotoId]')
  }
}

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string; fotoId: string }> }
) {
  try {
    const auth = await requireAuth(request)
    if (auth instanceof NextResponse) return auth
    const adminErr = requireAdmin(auth.userContext)
    if (adminErr) return adminErr

    const { id: campingplatzId, fotoId } = await context.params
    if (!campingplatzId || !fotoId) {
      return NextResponse.json({ success: false, error: 'Fehlende Parameter' }, { status: 400 })
    }

    const parsedBody = await parseJsonBody(request, fotoSchema)
    if (parsedBody instanceof NextResponse) return parsedBody
    const body = parsedBody.data
    if (!body.setCover) {
      return NextResponse.json({ success: false, error: 'setCover erforderlich' }, { status: 400 })
    }

    const env = process.env as unknown as CloudflareEnv
    const db = await getDB(env)
    const cp = await getCampingplatzById(db, campingplatzId)
    if (!cp) {
      return NextResponse.json({ success: false, error: 'Nicht gefunden' }, { status: 404 })
    }

    const ok = await setCampingplatzCoverFoto(db, campingplatzId, fotoId)
    if (!ok) {
      return NextResponse.json({ success: false, error: 'Cover konnte nicht gesetzt werden' }, { status: 400 })
    }

    return NextResponse.json({ success: true })
  } catch (error: unknown) {
    return serverError(error, 'PATCH /api/campingplaetze/[id]/fotos/[fotoId]')
  }
}
