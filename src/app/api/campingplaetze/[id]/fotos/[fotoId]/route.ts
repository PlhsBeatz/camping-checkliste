import { NextResponse } from 'next/server'
import {
  getCampingplatzById,
  deleteCampingplatzFoto,
  setCampingplatzCoverFoto,
} from '@/lib/db/campingplaetze'
import { getTeamR2 } from '@/lib/db/client'
import { legacyNull, withAuth, apiErrorResponse } from '@/lib/api-handler'
import { z } from 'zod'

const fotoSchema = z.object({ setCover: z.boolean().nullish().transform(legacyNull) })

type Params = { id: string; fotoId: string }

export const DELETE = withAuth<Params>(
  async ({ db, env, params, tenant }) => {
    const { id: campingplatzId, fotoId } = params
    if (!campingplatzId || !fotoId) {
      return apiErrorResponse(400, 'validation', 'Fehlende Parameter')
    }

    const cp = await getCampingplatzById(db, tenant.id, campingplatzId)
    if (!cp) {
      return apiErrorResponse(404, 'not_found', 'Nicht gefunden')
    }

    const { deleted, r2_object_key } = await deleteCampingplatzFoto(db, tenant.id, campingplatzId, fotoId)
    if (!deleted) {
      return apiErrorResponse(404, 'not_found', 'Foto nicht gefunden')
    }

    if (r2_object_key) {
      const bucket = await getTeamR2(env, tenant.id)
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
      return apiErrorResponse(400, 'validation', 'Fehlende Parameter')
    }
    if (!body.setCover) {
      return apiErrorResponse(400, 'validation', 'setCover erforderlich')
    }

    const cp = await getCampingplatzById(db, tenant.id, campingplatzId)
    if (!cp) {
      return apiErrorResponse(404, 'not_found', 'Nicht gefunden')
    }

    const ok = await setCampingplatzCoverFoto(db, tenant.id, campingplatzId, fotoId)
    if (!ok) {
      return apiErrorResponse(400, 'validation', 'Cover konnte nicht gesetzt werden')
    }

    return NextResponse.json({ success: true })
  },
  { route: 'PATCH /api/campingplaetze/[id]/fotos/[fotoId]', role: 'admin', schema: fotoSchema }
)
