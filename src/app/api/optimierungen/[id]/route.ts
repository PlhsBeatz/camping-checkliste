import { NextResponse } from 'next/server'
import { getTeamR2 } from '@/lib/db/client'
import { r2KeyGehoertZumTeam } from '@/lib/r2-team'
import { updateOptimierung, deleteOptimierung, getOptimierungById } from '@/lib/db/optimierungen'
import { requireWriteOptimierung, requireReadOptimierung } from '@/lib/api-auth'
import { ApiError, withAuth, apiErrorResponse } from '@/lib/api-handler'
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
      return apiErrorResponse(404, 'not_found', 'Nicht gefunden')
    }
    return NextResponse.json({ success: true, data })
  },
  { modul: 'optimierungen', route: 'GET /api/optimierungen/[id]', permission: requireReadOptimierung }
)

export const PUT = withAuth<{ id: string }, typeof updateSchema>(
  async ({ db, body, params, tenant }) => {
    if (Object.values(body).every((v) => v === undefined)) {
      return apiErrorResponse(400, 'validation', 'Keine Felder zum Aktualisieren')
    }
    if (body.titel !== undefined && !body.titel) {
      return apiErrorResponse(400, 'validation', 'titel darf nicht leer sein')
    }

    const ok = await updateOptimierung(db, tenant.id, params.id, body)
    if (ok === null) throw new ApiError(404, 'not_found')
    if (!ok) {
      return apiErrorResponse(500, 'internal', 'Aktualisierung fehlgeschlagen')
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
      const bucket = await getTeamR2(env, tenant.id)
      // Nur Dateien des Teams löschen – ein Verweis auf fremde oder Plattformdateien bleibt folgenlos
      const eigene = r2Keys.filter((key) => r2KeyGehoertZumTeam(key, tenant.id))
      if (bucket && eigene.length > 0) {
        await bucket.delete(eigene)
      }
    }
    return NextResponse.json({ success: true })
  },
  { modul: 'optimierungen', route: 'DELETE /api/optimierungen/[id]', permission: requireWriteOptimierung }
)
