import { NextResponse } from 'next/server'
import { getCampingplatzById } from '@/lib/db/campingplaetze'
import { researchPlatzplanForCampingplatz } from '@/lib/platzplan-research'
import { withAuth } from '@/lib/api-handler'

export const POST = withAuth<{ id: string }>(
  async ({ db, env, params, tenant }) => {
    const { id } = params
    const cp = await getCampingplatzById(db, tenant.id, id)
    if (!cp) {
      return NextResponse.json({ success: false, error: 'Campingplatz nicht gefunden' }, { status: 404 })
    }
    const result = await researchPlatzplanForCampingplatz(db, tenant.id, id, {
      apiKey: env.OPENROUTER_API_KEY?.trim() ?? null,
    })
    return NextResponse.json({ success: true, data: result })
  },
  { route: 'POST /api/campingplaetze/[id]/research-platzplan', role: 'admin' }
)
