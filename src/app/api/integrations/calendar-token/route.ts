import { NextRequest, NextResponse } from 'next/server'
import {
  ensureCalendarIntegrationToken,
  rotateCalendarIntegrationToken,
} from '@/lib/integration-db'
import { ICAL_FEED_META, icalFeedTexte } from '@/lib/ical-vacations'
import type { Locale } from '@/i18n/config'
import { withAuth } from '@/lib/api-handler'
import { requireManageIntegrations } from '@/lib/api-auth'

function buildFeedUrls(origin: string, token: string, locale: Locale) {
  return ICAL_FEED_META.map((meta) => {
    const texte = icalFeedTexte(meta.feedKey, locale)
    const params = new URLSearchParams()
    params.set('token', token)
    params.set('view', meta.view)
    if (meta.includeDeparture) params.set('include_departure', '1')
    return {
      feedKey: meta.feedKey,
      label: texte.label,
      description: texte.description,
      path: `/api/integrations/calendar.ics?${params.toString()}`,
      url: `${origin}/api/integrations/calendar.ics?${params.toString()}`,
    }
  })
}

function requestOrigin(request: NextRequest): string {
  const proto = request.headers.get('x-forwarded-proto') ?? 'https'
  const host = request.headers.get('x-forwarded-host') ?? request.headers.get('host')
  if (host) return `${proto}://${host}`
  return request.nextUrl.origin
}

/** Aktiven Kalender-Token laden bzw. automatisch anlegen. */
export const GET = withAuth(
  async ({ request, db, tenant, userContext }) => {
    const ensured = await ensureCalendarIntegrationToken(db, tenant.id)
    if (!ensured) {
      return NextResponse.json(
        { error: 'Kalender-Token konnte nicht erstellt werden' },
        { status: 500 }
      )
    }

    const origin = requestOrigin(request)
    return NextResponse.json({
      success: true,
      data: {
        token: ensured.token,
        created: ensured.created,
        feeds: buildFeedUrls(origin, ensured.token, userContext.sprache),
      },
    })
  },
  { route: 'GET /api/integrations/calendar-token', permission: requireManageIntegrations }
)

/** Kalender-Token rotieren (widerruft den bisherigen). */
export const POST = withAuth(
  async ({ request, db, tenant, userContext }) => {
    const rotated = await rotateCalendarIntegrationToken(db, tenant.id)
    if (!rotated) {
      return NextResponse.json(
        { error: 'Kalender-Token konnte nicht erneuert werden' },
        { status: 500 }
      )
    }

    const origin = requestOrigin(request)
    return NextResponse.json({
      success: true,
      data: {
        token: rotated.token,
        feeds: buildFeedUrls(origin, rotated.token, userContext.sprache),
      },
    })
  },
  { route: 'POST /api/integrations/calendar-token', permission: requireManageIntegrations }
)
