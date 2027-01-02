/**
 * Helper für API-Route-Authentifizierung
 */

import { NextResponse } from 'next/server'
import type { NextRequest } from 'next/server'
import { getSession, isAdminRole, clearAuthCookie } from '@/lib/auth'
import { userTokenVersion } from '@/lib/db/token-version'
import { getDB, CloudflareEnv } from '@/lib/db/client'
import { getBenutzerMitMitgliedschaft } from '@/lib/db/mitgliedschaften'
import { buildUserContext, type UserContext } from '@/lib/permissions'
import {
  canManageBackups,
  canManageBookingImports,
  canViewApiNutzung,
  canManageIntegrations,
  canReadOptimierung,
  canReadWartung,
  canWriteOptimierung,
  canWriteWartung,
} from '@/lib/permissions'
import { apiErrorResponse } from '@/lib/api-error-response'
import { TEAM_HEADER, teamPasst } from '@/lib/team-header'

export async function requireAuth(
  request: NextRequest
): Promise<{ session: Awaited<ReturnType<typeof getSession>>; userContext: UserContext } | NextResponse> {
  const session = await getSession(request)
  if (!session) {
    return apiErrorResponse(401, 'unauthorized', 'Nicht angemeldet')
  }
  const env = process.env as unknown as CloudflareEnv
  const db = await getDB(env)
  // Benutzer + Mitgliedschaft im aktiven Team (JWT `mid`, sonst älteste) in einer Abfrage (#402)
  const user = await getBenutzerMitMitgliedschaft(db, session.id, session.mandantId)
  // User gelöscht oder Sitzung widerrufen (token_version hochgezählt)
  if (!user || userTokenVersion(user) !== session.tokenVersion) {
    return clearAuthCookie(apiErrorResponse(401, 'unauthorized', 'Nicht angemeldet'))
  }
  const mitgliedschaft = user.mitgliedschaft
  if (!mitgliedschaft) {
    return apiErrorResponse(403, 'no_membership')
  }
  // Client hält Daten eines anderen Teams (entfernt → Rückfall auf ein anderes Team, oder Teamwechsel
  // in einem anderen Tab): nicht still umschalten, sondern den Client neu laden lassen (#405)
  if (!teamPasst(request.headers.get(TEAM_HEADER), mitgliedschaft.mandantId)) {
    return apiErrorResponse(409, 'team_gewechselt')
  }
  if (mitgliedschaft.mandant.status !== 'aktiv') {
    return apiErrorResponse(403, 'tenant_locked')
  }
  await merkeAktivitaet(db, mitgliedschaft.mandantId, mitgliedschaft.mandant.zuletztAktiv)
  const userContext = await buildUserContext(db, user, mitgliedschaft)
  return { session, userContext }
}

/**
 * Letzte Aktivität des Teams für die Betriebsübersicht (#410): höchstens ein Schreibzugriff je Team und
 * Tag (der Stand kommt aus der ohnehin geladenen Mitgliedschaft). Fehler bremsen die Anfrage nicht.
 */
async function merkeAktivitaet(db: D1Database, mandantId: string, zuletztAktiv: string | null | undefined) {
  const heute = new Date().toISOString().slice(0, 10)
  if (zuletztAktiv === heute) return
  try {
    await db
      .prepare('UPDATE mandanten SET zuletzt_aktiv = ? WHERE id = ? AND (zuletzt_aktiv IS NULL OR zuletzt_aktiv < ?)')
      .bind(heute, mandantId, heute)
      .run()
  } catch {
    /* nur Anzeige im Betriebsbereich */
  }
}

/**
 * Betreiber der Installation (#410): gültige Sitzung und `users.ist_betreiber = 1`. Bewusst ohne
 * Team-Prüfung – Betreiber-Routen arbeiten nur mit Plattformdaten, nie mit Inhalten eines Teams.
 */
export async function requireBetreiber(
  request: NextRequest
): Promise<{ session: NonNullable<Awaited<ReturnType<typeof getSession>>>; betreiber: { userId: string; email: string } } | NextResponse> {
  const session = await getSession(request)
  if (!session) {
    return apiErrorResponse(401, 'unauthorized', 'Nicht angemeldet')
  }
  const env = process.env as unknown as CloudflareEnv
  const db = await getDB(env)
  const user = await db
    .prepare('SELECT id, email, token_version, ist_betreiber FROM users WHERE id = ?')
    .bind(session.id)
    .first<{ id: string; email: string; token_version: number | null; ist_betreiber: number | null }>()
  if (!user || userTokenVersion(user) !== session.tokenVersion) {
    return clearAuthCookie(apiErrorResponse(401, 'unauthorized', 'Nicht angemeldet'))
  }
  if (user.ist_betreiber !== 1) {
    return apiErrorResponse(403, 'forbidden', 'Nur für den Betreiber')
  }
  return { session, betreiber: { userId: user.id, email: user.email } }
}

/**
 * Nur JWT-Session prüfen – ohne D1. Kein Sitzungs-Widerruf (token_version) –
 * nur für unkritische, lesende Proxys verwenden.
 * Für häufige, lesende Proxys (Kacheln, Overpass), damit Free-Tier
 * CPU/Subrequests nicht pro Aufruf an der DB hängen.
 */
export async function requireSession(
  request: NextRequest
): Promise<{ session: NonNullable<Awaited<ReturnType<typeof getSession>>> } | NextResponse> {
  const session = await getSession(request)
  if (!session) {
    return apiErrorResponse(401, 'unauthorized', 'Nicht angemeldet')
  }
  return { session }
}

/** Admin oder Inhaber des aktiven Teams */
export function requireAdmin(userContext: UserContext): NextResponse | null {
  if (!isAdminRole(userContext.role)) {
    return apiErrorResponse(403, 'forbidden', 'Das darfst du in diesem Team nicht.')
  }
  return null
}

/** Prüfung einer Fähigkeit (#348) als `permission` für `withAuth` – 403 ohne die Fähigkeit */
export function requireFaehigkeit(
  hatFaehigkeit: (userContext: UserContext) => boolean,
  message = 'Das darfst du in diesem Team nicht.'
): (userContext: UserContext) => NextResponse | null {
  return (userContext) =>
    hatFaehigkeit(userContext) ? null : apiErrorResponse(403, 'forbidden', message)
}

/** Integrationen (Tokens, Webhooks, Kalender-Feed, manueller Cron) */
export const requireManageIntegrations = requireFaehigkeit(
  canManageIntegrations,
  'Keine Berechtigung (Inhaber erforderlich)'
)

/** Nutzung kostenpflichtiger APIs einsehen (#352) */
export const requireViewApiNutzung = requireFaehigkeit(
  canViewApiNutzung,
  'Keine Berechtigung (Inhaber erforderlich)'
)

/** Offene Buchungsimporte (Liste, Mailinhalt, Zuordnen) – #418 */
export const requireManageBookingImports = requireFaehigkeit(canManageBookingImports)

/** Datensicherung (Export, Import, R2-Dateien) */
export const requireManageBackups = requireFaehigkeit(
  canManageBackups,
  'Keine Berechtigung (Inhaber erforderlich)'
)

export function requireReadWartung(userContext: UserContext): NextResponse | null {
  if (!canReadWartung(userContext)) {
    return apiErrorResponse(403, 'forbidden', 'Keine Berechtigung (Wartung lesen)')
  }
  return null
}

export function requireWriteWartung(userContext: UserContext): NextResponse | null {
  if (!canWriteWartung(userContext)) {
    return apiErrorResponse(403, 'forbidden', 'Keine Berechtigung (Wartung bearbeiten)')
  }
  return null
}

export function requireReadOptimierung(userContext: UserContext): NextResponse | null {
  if (!canReadOptimierung(userContext)) {
    return apiErrorResponse(403, 'forbidden', 'Keine Berechtigung (Optimierungen lesen)')
  }
  return null
}

export function requireWriteOptimierung(userContext: UserContext): NextResponse | null {
  if (!canWriteOptimierung(userContext)) {
    return apiErrorResponse(403, 'forbidden', 'Keine Berechtigung (Optimierungen bearbeiten)')
  }
  return null
}
