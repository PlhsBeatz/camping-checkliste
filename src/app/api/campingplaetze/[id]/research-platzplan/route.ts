import { NextResponse } from 'next/server'
import { getCampingplatzById } from '@/lib/db/campingplaetze'
import { researchPlatzplanForCampingplatz } from '@/lib/platzplan-research'
import { withAuth, apiErrorResponse } from '@/lib/api-handler'

export const POST = withAuth<{ id: string }>(
  async ({ db, env, params, tenant }) => {
    const { id } = params
    const cp = await getCampingplatzById(db, tenant.id, id)
    if (!cp) {
      return apiErrorResponse(404, 'not_found', 'Campingplatz nicht gefunden')
    }
    const result = await researchPlatzplanForCampingplatz(db, tenant.id, id, {
      apiKey: env.OPENROUTER_API_KEY?.trim() ?? null,
    })
    return NextResponse.json({ success: true, data: result })
  },
  { route: 'POST /api/campingplaetze/[id]/research-platzplan', role: 'admin' }
)
