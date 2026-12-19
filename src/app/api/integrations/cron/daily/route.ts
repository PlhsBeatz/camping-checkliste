import { NextRequest, NextResponse } from 'next/server'
import { wirksameModule } from '@/lib/db/module'
import type { Modul } from '@/lib/module'
import type { D1Database } from '@cloudflare/workers-types'
import { getCampingPhotosR2, getDB, type CloudflareEnv } from '@/lib/db/client'
import { loescheFaelligeMandanten } from '@/lib/betrieb/loeschen'
import { todayInAppTimezone } from '@/lib/app-timezone'
import { markiereTageslauf, offeneTeamsFuerTageslauf, type TageslaufTeam } from '@/lib/tageslauf'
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
import { refreshPackingPatternsFuerTeam } from '@/lib/packing-patterns'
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

/** Tageslauf eines Teams (#408) – Fehler einer Aufgabe stoppen die übrigen nicht */
async function tageslaufTeam(db: D1Database, env: CloudflareEnv, team: TageslaufTeam) {
  const log = { route: '/api/integrations/cron/daily', mandantId: team.id }
  const schritt = async <T,>(name: string, fn: () => Promise<T>): Promise<T | null> => {
    try {
      return await fn()
    } catch (error) {
      logger.error(`Tageslauf ${name}`, error, log)
      return null
    }
  }
  // Abgeschaltete Module erzeugen keine Erinnerungen und keine Hintergrundarbeit (#255)
  const aktiveModule = await wirksameModule(db, team.id)
  const wennModul = <T,>(modul: Modul, name: string, fn: () => Promise<T>) =>
    aktiveModule.has(modul) ? schritt(name, fn) : Promise.resolve(null)
  return {
    mandant_id: team.id,
    datum: team.heute,
    processed_vacations: await schritt('Integrationen', () => processIntegrationCron(db, team.id, team.heute)),
    optimierung_reminders: await wennModul('optimierungen', 'Optimierungen', () =>
      processOptimierungFaelligkeitPush(db, team.id, team.heute)
    ),
    wartung_reminders: await wennModul('wartung', 'Wartung', () =>
      processWartungFaelligkeitPush(db, team.id, team.heute)
    ),
    restzahlung_reminders: await schritt('Restzahlung', () => processRestzahlungPush(db, team.id, team.heute)),
    verbrauch_endstand_reminders: await wennModul('verbrauch', 'Verbrauch-Endstand', () =>
      processVerbrauchEndstandPush(db, team.id, team.heute)
    ),
    packing_patterns: await wennModul('vorschlaege', 'Packmuster', () =>
      refreshPackingPatternsFuerTeam(db, team.id, {
        // KI-Bestätigung nur mit eingeschalteter KI-Recherche
        apiKey: aktiveModule.has('ki_recherche') ? (env.OPENROUTER_API_KEY?.trim() ?? null) : null,
      })
    ),
  }
}

/** Plattformweite Aufgaben, einmal täglich (Aufruf mit `?plattform=1`) */
async function tageslaufPlattform(db: D1Database, env: CloudflareEnv) {
  const route = '/api/integrations/cron/daily'
  let feedbackStatus: Awaited<ReturnType<typeof processFeedbackStatusPush>> | null = null
  try {
    feedbackStatus = await processFeedbackStatusPush(db)
  } catch (error) {
    logger.error('Cron Feedback-Status', error, { route })
  }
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
    logger.error('Cron Platzplan-Suche', error, { route })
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
    logger.error('Cron Campingplatz-Datenprüfung', error, { route })
  }
  let icalRefresh = { ok: 0, failed: 0 }
  try {
    icalRefresh = await refreshAllIcalCachesAlleTeams(db)
  } catch (error) {
    logger.error('Cron iCal-Refresh', error, { route })
  }
  // Teams mit abgelaufener Löschfrist endgültig entfernen (#410)
  let geloeschteTeams: string[] = []
  try {
    geloeschteTeams = await loescheFaelligeMandanten(db, await getCampingPhotosR2(env), todayInAppTimezone())
  } catch (error) {
    logger.error('Cron Teams endgültig löschen', error, { route })
  }
  return {
    geloeschte_teams: geloeschteTeams,
    feedback_status_reminders: feedbackStatus,
    platzplan_jobs: platzplanJobs,
    place_update: placeUpdateJobs,
    ical_refresh: icalRefresh,
  }
}

/**
 * Stündlicher Cron (#408): je Aufruf wenige Teams, deren Ortszeit 05:00 erreicht hat und die heute
 * noch nicht dran waren; mit `?plattform=1` zusätzlich die plattformweiten Aufgaben.
 */
export async function GET(request: NextRequest) {
  if (!verifyCronSecret(request)) {
    return apiErrorResponse(401, 'unauthorized', 'Unauthorized')
  }

  try {
    const env = process.env as unknown as CloudflareEnv
    const db = await getDB(env)
    const teams = await offeneTeamsFuerTageslauf(db, new Date())
    const ergebnisse = []
    for (const team of teams) {
      await markiereTageslauf(db, team.id, team.heute)
      ergebnisse.push(await tageslaufTeam(db, env, team))
    }
    const plattform =
      request.nextUrl.searchParams.get('plattform') === '1' ? await tageslaufPlattform(db, env) : null
    return NextResponse.json({ success: true, data: { teams: ergebnisse, plattform } })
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
