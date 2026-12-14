import { NextResponse } from 'next/server'
import {
  getCampingplatzById,
  deleteCampingplatzFoto,
  setCampingplatzCoverFoto,
} from '@/lib/db/campingplaetze'
import { getCampingPhotosR2 } from '@/lib/db/client'
import { legacyNull, withAuth } from '@/lib/api-handler'
import { z } from 'zod'

const fotoSchema = z.object({ setCover: z.boolean().nullish().transform(legacyNull) })

type Params = { id: string; fotoId: string }

export const DELETE = withAuth<Params>(
  async ({ db, env, params, tenant }) => {
    const { id: campingplatzId, fotoId } = params
    if (!campingplatzId || !fotoId) {
      return NextResponse.json({ success: false, error: 'Fehlende Parameter' }, { status: 400 })
    }

    const cp = await getCampingplatzById(db, tenant.id, campingplatzId)
    if (!cp) {
      return NextResponse.json({ success: false, error: 'Nicht gefunden' }, { status: 404 })
    }

    const { deleted, r2_object_key } = await deleteCampingplatzFoto(db, tenant.id, campingplatzId, fotoId)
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
  },
  { route: 'DELETE /api/campingplaetze/[id]/fotos/[fotoId]', role: 'admin' }
)

export const PATCH = withAuth<Params, typeof fotoSchema>(
  async ({ db, body, params, tenant }) => {
    const { id: campingplatzId, fotoId } = params
    if (!campingplatzId || !fotoId) {
      return NextResponse.json({ success: false, error: 'Fehlende Parameter' }, { status: 400 })
    }
    if (!body.setCover) {
      return NextResponse.json({ success: false, error: 'setCover erforderlich' }, { status: 400 })
    }

    const cp = await getCampingplatzById(db, tenant.id, campingplatzId)
    if (!cp) {
      return NextResponse.json({ success: false, error: 'Nicht gefunden' }, { status: 404 })
    }

    const ok = await setCampingplatzCoverFoto(db, tenant.id, campingplatzId, fotoId)
    if (!ok) {
      return NextResponse.json({ success: false, error: 'Cover konnte nicht gesetzt werden' }, { status: 400 })
    }

    return NextResponse.json({ success: true })
  },
  { route: 'PATCH /api/campingplaetze/[id]/fotos/[fotoId]', role: 'admin', schema: fotoSchema }
)
