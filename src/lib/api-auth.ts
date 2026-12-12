/**
 * Helper für API-Route-Authentifizierung
 */

import { NextResponse } from 'next/server'
import type { NextRequest } from 'next/server'
import { getSession, isAdminRole, clearAuthCookie } from '@/lib/auth'
import { userTokenVersion } from '@/lib/db/token-version'
import { getDB, CloudflareEnv } from '@/lib/db/client'
import { getUserById } from '@/lib/db/users'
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

export async function requireAuth(
  request: NextRequest
): Promise<{ session: Awaited<ReturnType<typeof getSession>>; userContext: UserContext } | NextResponse> {
  const session = await getSession(request)
  if (!session) {
    return apiErrorResponse(401, 'unauthorized', 'Nicht angemeldet')
  }
  const env = process.env as unknown as CloudflareEnv
  const db = await getDB(env)
  const user = await getUserById(db, session.id)
  // User gelöscht oder Sitzung widerrufen (token_version hochgezählt)
  if (!user || userTokenVersion(user) !== session.tokenVersion) {
    return clearAuthCookie(apiErrorResponse(401, 'unauthorized', 'Nicht angemeldet'))
  }
  const userContext = await buildUserContext(db, {
    id: user.id,
    email: user.email,
    role: user.role,
    mitreisender_id: user.mitreisender_id,
  })
  return { session, userContext }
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

/** Haushalt-Admin oder System-Admin */
export function requireAdmin(userContext: UserContext): NextResponse | null {
  if (!isAdminRole(userContext.role)) {
    return apiErrorResponse(403, 'forbidden', 'Keine Berechtigung')
  }
  return null
}

/** Prüfung einer Fähigkeit (#348) als `permission` für `withAuth` – 403 ohne die Fähigkeit */
export function requireFaehigkeit(
  hatFaehigkeit: (userContext: UserContext) => boolean,
  message = 'Keine Berechtigung'
): (userContext: UserContext) => NextResponse | null {
  return (userContext) =>
    hatFaehigkeit(userContext) ? null : apiErrorResponse(403, 'forbidden', message)
}

/** Integrationen (Tokens, Webhooks, Kalender-Feed, manueller Cron) */
export const requireManageIntegrations = requireFaehigkeit(
  canManageIntegrations,
  'Keine Berechtigung (System-Admin erforderlich)'
)

/** Nutzung kostenpflichtiger APIs einsehen (#352) */
export const requireViewApiNutzung = requireFaehigkeit(
  canViewApiNutzung,
  'Keine Berechtigung (System-Admin erforderlich)'
)

/** Offene Buchungsimporte (Liste, Mailinhalt, Zuordnen) – #418 */
export const requireManageBookingImports = requireFaehigkeit(canManageBookingImports)

/** Datensicherung (Export, Import, R2-Dateien) */
export const requireManageBackups = requireFaehigkeit(
  canManageBackups,
  'Keine Berechtigung (System-Admin erforderlich)'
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
