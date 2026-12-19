import { NextResponse } from 'next/server'
import { getCampingPhotosR2 } from '@/lib/db/client'
import { updateOptimierung, deleteOptimierung, getOptimierungById } from '@/lib/db/optimierungen'
import { requireWriteOptimierung, requireReadOptimierung } from '@/lib/api-auth'
import { ApiError, withAuth } from '@/lib/api-handler'
import { optimierungFields } from '@/lib/optimierung-schemas'
import { z } from 'zod'

const updateSchema = z.object({
  ...optimierungFields,
  reihenfolge: z.number().finite().optional(),
})

export const GET = withAuth<{ id: string }>(
  async ({ db, params, tenant }) => {
    const data = await getOptimierungById(db, tenant.id, params.id)
    if (!data) {
      return NextResponse.json({ success: false, error: 'Nicht gefunden' }, { status: 404 })
    }
    return NextResponse.json({ success: true, data })
  },
  { modul: 'optimierungen', route: 'GET /api/optimierungen/[id]', permission: requireReadOptimierung }
)

export const PUT = withAuth<{ id: string }, typeof updateSchema>(
  async ({ db, body, params, tenant }) => {
    if (Object.values(body).every((v) => v === undefined)) {
      return NextResponse.json({ error: 'Keine Felder zum Aktualisieren' }, { status: 400 })
    }
    if (body.titel !== undefined && !body.titel) {
      return NextResponse.json({ error: 'titel darf nicht leer sein' }, { status: 400 })
    }

    const ok = await updateOptimierung(db, tenant.id, params.id, body)
    if (ok === null) throw new ApiError(404, 'not_found')
    if (!ok) {
      return NextResponse.json({ error: 'Aktualisierung fehlgeschlagen' }, { status: 500 })
    }
    return NextResponse.json({ success: true })
  },
  { modul: 'optimierungen', route: 'PUT /api/optimierungen/[id]', schema: updateSchema, permission: requireWriteOptimierung }
)

export const DELETE = withAuth<{ id: string }>(
  async ({ db, env, params, tenant }) => {
    const { deleted, r2Keys } = await deleteOptimierung(db, tenant.id, params.id)
    // Unbekannt oder anderes Team
    if (!deleted) throw new ApiError(404, 'not_found')
    if (r2Keys.length > 0) {
      const bucket = await getCampingPhotosR2(env)
      if (bucket) {
        await Promise.all(r2Keys.map((key) => bucket.delete(key)))
      }
    }
    return NextResponse.json({ success: true })
  },
  { modul: 'optimierungen', route: 'DELETE /api/optimierungen/[id]', permission: requireWriteOptimierung }
)
