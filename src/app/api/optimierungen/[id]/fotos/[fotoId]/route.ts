import { NextResponse } from 'next/server'
import { getTeamR2 } from '@/lib/db/client'
import { getOptimierungById, deleteOptimierungFoto } from '@/lib/db/optimierungen'
import { requireWriteOptimierung } from '@/lib/api-auth'
import { withAuth, apiErrorResponse } from '@/lib/api-handler'

export const DELETE = withAuth<{ id: string; fotoId: string }>(
  async ({ db, env, params, tenant }) => {
    const { id: optimierungId, fotoId } = params
    const opt = await getOptimierungById(db, tenant.id, optimierungId)
    if (!opt) {
      return apiErrorResponse(404, 'not_found', 'Nicht gefunden')
    }

    const { deleted, r2_object_key } = await deleteOptimierungFoto(db, tenant.id, optimierungId, fotoId)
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
  { modul: 'optimierungen', route: 'DELETE /api/optimierungen/[id]/fotos/[fotoId]', permission: requireWriteOptimierung }
)
