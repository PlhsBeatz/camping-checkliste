import { NextResponse } from 'next/server'
import { getCampingplatzById } from '@/lib/db/campingplaetze'
import { researchPlatzplanForCampingplatz } from '@/lib/platzplan-research'
import { withAuth } from '@/lib/api-handler'

export const POST = withAuth<{ id: string }>(
  async ({ db, env, params }) => {
    const { id } = params
    const cp = await getCampingplatzById(db, id)
    if (!cp) {
      return NextResponse.json({ success: false, error: 'Campingplatz nicht gefunden' }, { status: 404 })
    }
    const result = await researchPlatzplanForCampingplatz(db, id, {
      apiKey: env.OPENROUTER_API_KEY?.trim() ?? null,
    })
    return NextResponse.json({ success: true, data: result })
  },
  { route: 'POST /api/campingplaetze/[id]/research-platzplan', role: 'admin' }
)
