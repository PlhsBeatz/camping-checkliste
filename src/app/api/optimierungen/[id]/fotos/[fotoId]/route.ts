import { NextResponse } from 'next/server'
import { getTeamR2 } from '@/lib/db/client'
import { getOptimierungById, deleteOptimierungFoto } from '@/lib/db/optimierungen'
import { requireWriteOptimierung } from '@/lib/api-auth'
import { withAuth } from '@/lib/api-handler'

export const DELETE = withAuth<{ id: string; fotoId: string }>(
  async ({ db, env, params, tenant }) => {
    const { id: optimierungId, fotoId } = params
    const opt = await getOptimierungById(db, tenant.id, optimierungId)
    if (!opt) {
      return NextResponse.json({ success: false, error: 'Nicht gefunden' }, { status: 404 })
    }

    const { deleted, r2_object_key } = await deleteOptimierungFoto(db, tenant.id, optimierungId, fotoId)
    if (!deleted) {
      return NextResponse.json({ success: false, error: 'Foto nicht gefunden' }, { status: 404 })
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
