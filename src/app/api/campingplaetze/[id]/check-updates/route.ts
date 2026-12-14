import { NextResponse } from 'next/server'
import { getCampingplatzById } from '@/lib/db/campingplaetze'
import { checkCampingplatzForUpdates } from '@/lib/campingplatz-change-check'
import { withAuth } from '@/lib/api-handler'

export const POST = withAuth<{ id: string }>(
  async ({ db, env, params, tenant }) => {
    const { id } = params
    const cp = await getCampingplatzById(db, tenant.id, id)
    if (!cp) {
      return NextResponse.json({ success: false, error: 'Campingplatz nicht gefunden' }, { status: 404 })
    }

    const result = await checkCampingplatzForUpdates(db, tenant.id, id, {
      googleApiKey: env.GOOGLE_MAPS_API_KEY?.trim() ?? null,
      openRouterKey: env.OPENROUTER_API_KEY?.trim() ?? null,
      allowRecrawl: true,
    })

    return NextResponse.json({
      success: true,
      data: {
        changes: result.changes,
        suggestionId: result.suggestionId,
        recrawled: result.recrawled,
      },
    })
  },
  { route: 'POST /api/campingplaetze/[id]/check-updates', role: 'admin' }
)
