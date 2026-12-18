import { NextResponse } from 'next/server'
import { z } from 'zod'
import { ApiError, withAuth, zRequiredText } from '@/lib/api-handler'
import { ladeInhaberEin } from '@/lib/betrieb/mandanten'

const schema = z.object({ name: zRequiredText(100) })

/** Betriebsbereich (#410): Inhaber einladen – Person im Standard-Haushalt + Einladungslink */
export const POST = withAuth<{ id: string }, typeof schema>(
  async ({ request, db, body, params, betreiber }) => {
    const einladung = await ladeInhaberEin(db, betreiber, params.id, body.name)
    if (!einladung) throw new ApiError(404, 'not_found', 'Team nicht gefunden, nicht aktiv oder ohne Haushalt')
    const host = request.headers.get('x-forwarded-host') ?? request.headers.get('host')
    const proto = request.headers.get('x-forwarded-proto') ?? (host?.includes('localhost') ? 'http' : 'https')
    const baseUrl = host ? `${proto}://${host}` : (process.env.NEXT_PUBLIC_APP_URL ?? '')
    return NextResponse.json({ success: true, data: { link: `${baseUrl}/einladung/${einladung.token}` } })
  },
  { route: 'POST /api/betrieb/mandanten/[id]/inhaber', operator: true, schema }
)
