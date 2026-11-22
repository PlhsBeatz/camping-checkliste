import { NextRequest, NextResponse } from 'next/server'
import { getCampingplatzById } from '@/lib/db/campingplaetze'
import { getDB, type CloudflareEnv } from '@/lib/db/client'
import { requireAuth, requireAdmin } from '@/lib/api-auth'
import { checkCampingplatzForUpdates } from '@/lib/campingplatz-change-check'
import { serverError } from '@/lib/api-handler'

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireAuth(request)
    if (auth instanceof NextResponse) return auth
    const adminErr = requireAdmin(auth.userContext)
    if (adminErr) return adminErr

    const { id } = await context.params
    const env = process.env as unknown as CloudflareEnv
    const db = await getDB(env)
    const cp = await getCampingplatzById(db, id)
    if (!cp) {
      return NextResponse.json({ success: false, error: 'Campingplatz nicht gefunden' }, { status: 404 })
    }

    const result = await checkCampingplatzForUpdates(db, id, {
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
  } catch (error: unknown) {
    return serverError(error, 'POST /api/campingplaetze/[id]/check-updates')
  }
}
