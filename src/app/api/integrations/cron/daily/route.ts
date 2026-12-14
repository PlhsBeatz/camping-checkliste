import { NextRequest, NextResponse } from 'next/server'
import { getDB, type CloudflareEnv } from '@/lib/db/client'
import { getPackingItems } from '@/lib/db/packing'
import { getVacations } from '@/lib/db/vacations'
import { requireAuth, requireManageIntegrations } from '@/lib/api-auth'
import { buildTripStatusPayload, findRelevantVacation } from '@/lib/trip-readiness'
import { processIntegrationCron } from '@/lib/integration-events'
import { processOptimierungFaelligkeitPush } from '@/lib/optimierung-push-reminders'
import { processRestzahlungPush } from '@/lib/restzahlung-push-reminders'
import { processWartungFaelligkeitPush } from '@/lib/wartung-push-reminders'
import { processVerbrauchEndstandPush } from '@/lib/verbrauch-endstand-push'
import { processFeedbackStatusPush } from '@/lib/feedback-status-push'
import { refreshPackingPatternsAndSuggestions } from '@/lib/packing-patterns'
import {
  listCampingplaetzeForPlatzplanResearchAlleTeams,
  researchPlatzplanForCampingplatz,
} from '@/lib/platzplan-research'
import { processCampingplatzDataChecks } from '@/lib/campingplatz-change-check'
import { refreshAllIcalCachesAlleTeams } from '@/lib/integration-ical'
import { logger } from '@/lib/logger'
import { serverError } from '@/lib/api-handler'
import { apiErrorResponse } from '@/lib/api-error-response'

function verifyCronSecret(request: NextRequest): boolean {
  const expected = process.env.INTEGRATION_CRON_SECRET?.trim()
  if (!expected) return false
  const auth = request.headers.get('authorization')
  if (auth === `Bearer ${expected}`) return true
  const header = request.headers.get('x-cron-secret')
  return header === expected
}

export async function GET(request: NextRequest) {
  if (!verifyCronSecret(request)) {
    return apiErrorResponse(401, 'unauthorized', 'Unauthorized')
  }

  try {
    const env = process.env as unknown as CloudflareEnv
    const db = await getDB(env)
    const processed = await processIntegrationCron(db)
    const optimierungPush = await processOptimierungFaelligkeitPush(db)
    const wartungPush = await processWartungFaelligkeitPush(db)
    const restzahlungPush = await processRestzahlungPush(db)
    const verbrauchEndstandPush = await processVerbrauchEndstandPush(db)
    const feedbackStatusPush = await processFeedbackStatusPush(db)
    const packingPatterns = await refreshPackingPatternsAndSuggestions(db, {
      apiKey: env.OPENROUTER_API_KEY?.trim() ?? null,
    })
    let platzplanJobs = 0
    try {
      /* 2 statt 4: Website-Crawls plus Datenprüfung sonst Error 1102. */
      const missing = await listCampingplaetzeForPlatzplanResearchAlleTeams(db, 2)
      for (const { id, mandantId } of missing) {
        await researchPlatzplanForCampingplatz(db, mandantId, id, {
          apiKey: env.OPENROUTER_API_KEY?.trim() ?? null,
        })
        platzplanJobs++
      }
    } catch (error) {
      logger.error('Cron Platzplan-Suche', error, { route: '/api/integrations/cron/daily' })
    }
    let placeUpdateJobs = { checked: 0, withChanges: 0 }
    try {
      placeUpdateJobs = await processCampingplatzDataChecks(db, {
        googleApiKey: env.GOOGLE_MAPS_API_KEY?.trim() ?? null,
        /* Recrawl/KI nur, wenn in diesem Lauf keine Platzplan-Suche lief. */
        openRouterKey: platzplanJobs === 0 ? env.OPENROUTER_API_KEY?.trim() ?? null : null,
        allowRecrawl: platzplanJobs === 0,
      })
    } catch (error) {
      logger.error('Cron Campingplatz-Datenprüfung', error, { route: '/api/integrations/cron/daily' })
    }
    let icalRefresh = { ok: 0, failed: 0 }
    try {
      icalRefresh = await refreshAllIcalCachesAlleTeams(db)
    } catch (error) {
      logger.error('Cron iCal-Refresh', error, { route: '/api/integrations/cron/daily' })
    }
    return NextResponse.json({
      success: true,
      data: {
        processed_vacations: processed,
        optimierung_reminders: optimierungPush,
        wartung_reminders: wartungPush,
        restzahlung_reminders: restzahlungPush,
        verbrauch_endstand_reminders: verbrauchEndstandPush,
        feedback_status_reminders: feedbackStatusPush,
        packing_patterns: packingPatterns,
        platzplan_jobs: platzplanJobs,
        place_update: placeUpdateJobs,
        ical_refresh: icalRefresh,
      },
    })
  } catch (error: unknown) {
    return serverError(error, 'GET /api/integrations/cron/daily')
  }
}

/** Admin: Live-Vorschau des Integrations-Status */
export async function POST(request: NextRequest) {
  try {
    const auth = await requireAuth(request)
    if (auth instanceof NextResponse) return auth
    const adminErr = requireManageIntegrations(auth.userContext)
    if (adminErr) return adminErr

    const env = process.env as unknown as CloudflareEnv
    const db = await getDB(env)
    const vacations = await getVacations(db, auth.userContext.mandantId)
    const vacation = findRelevantVacation(vacations)
    if (!vacation) {
      return apiErrorResponse(404, 'not_found', 'Kein relevanter Urlaub')
    }
    const items = await getPackingItems(db, auth.userContext.mandantId, vacation.id)
    const data = buildTripStatusPayload(vacation, items)
    return NextResponse.json({ success: true, data })
  } catch (error: unknown) {
    return serverError(error, 'POST /api/integrations/cron/daily')
  }
}
