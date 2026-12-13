import { NextRequest, NextResponse } from 'next/server'
import { getDB, type CloudflareEnv } from '@/lib/db/client'
import { requireIntegrationAuth } from '@/lib/integration-auth'
import { getOrBuildIcalBody } from '@/lib/integration-ical'
import { parseIcalView, parseIncludeDeparture } from '@/lib/ical-vacations'
import { serverError } from '@/lib/api-handler'
import { apiErrorResponse } from '@/lib/api-error-response'

export async function GET(request: NextRequest) {
  try {
    const auth = await requireIntegrationAuth(request, {
      allowQueryToken: true,
      purpose: 'calendar',
    })
    if (auth instanceof NextResponse) return auth

    const view = parseIcalView(request.nextUrl.searchParams.get('view'))
    if (!view) {
      return apiErrorResponse(400, 'validation', 'view muss summary oder stays sein')
    }
    const includeDeparture = parseIncludeDeparture(
      request.nextUrl.searchParams.get('include_departure')
    )

    const env = process.env as unknown as CloudflareEnv
    const db = await getDB(env)
    const body = await getOrBuildIcalBody(db, auth.mandantId, view, includeDeparture)

    return new NextResponse(body, {
      status: 200,
      headers: {
        'Content-Type': 'text/calendar; charset=utf-8',
        'Cache-Control': 'public, max-age=300',
        'Content-Disposition': 'inline; filename="urlaube.ics"',
      },
    })
  } catch (error: unknown) {
    return serverError(error, 'GET /api/integrations/calendar.ics')
  }
}
