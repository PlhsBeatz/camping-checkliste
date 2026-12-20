import { NextResponse } from 'next/server'
import {
  getCampingplatzById,
  getCampingplatzFotos,
  getUrlaubCountForCampingplatz,
} from '@/lib/db/campingplaetze'
import { withAuth, apiErrorResponse } from '@/lib/api-handler'

export const GET = withAuth<{ id: string }>(
  async ({ db, params, tenant }) => {
    const { id } = params
    if (!id) {
      return apiErrorResponse(400, 'validation', 'Fehlende ID')
    }

    const campingplatz = await getCampingplatzById(db, tenant.id, id)
    if (!campingplatz) {
      return apiErrorResponse(404, 'not_found', 'Nicht gefunden')
    }

    const fotos = await getCampingplatzFotos(db, tenant.id, id)
    const urlaube_zuordnungen = await getUrlaubCountForCampingplatz(db, tenant.id, id)
    return NextResponse.json({
      success: true,
      data: {
        campingplatz: { ...campingplatz, urlaube_zuordnungen },
        fotos,
      },
    })
  },
  { route: 'GET /api/campingplaetze/[id]' }
)
