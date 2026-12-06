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
  canViewApiNutzung,
  canManageIntegrations,
  canReadOptimierung,
  canReadWartung,
  canWriteOptimierung,
  canWriteWartung,
} from '@/lib/permissions'

export async function requireAuth(
  request: NextRequest
): Promise<{ session: Awaited<ReturnType<typeof getSession>>; userContext: UserContext } | NextResponse> {
  const session = await getSession(request)
  if (!session) {
    return NextResponse.json({ error: 'Nicht angemeldet' }, { status: 401 })
  }
  const env = process.env as unknown as CloudflareEnv
  const db = await getDB(env)
  const user = await getUserById(db, session.id)
  // User gelöscht oder Sitzung widerrufen (token_version hochgezählt)
  if (!user || userTokenVersion(user) !== session.tokenVersion) {
    return clearAuthCookie(NextResponse.json({ error: 'Nicht angemeldet' }, { status: 401 }))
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
    return NextResponse.json({ error: 'Nicht angemeldet' }, { status: 401 })
  }
  return { session }
}

/** Haushalt-Admin oder System-Admin */
export function requireAdmin(userContext: UserContext): NextResponse | null {
  if (!isAdminRole(userContext.role)) {
    return NextResponse.json({ error: 'Keine Berechtigung' }, { status: 403 })
  }
  return null
}

/** Prüfung einer Fähigkeit (#348) als `permission` für `withAuth` – 403 ohne die Fähigkeit */
export function requireFaehigkeit(
  hatFaehigkeit: (userContext: UserContext) => boolean,
  message = 'Keine Berechtigung'
): (userContext: UserContext) => NextResponse | null {
  return (userContext) =>
    hatFaehigkeit(userContext) ? null : NextResponse.json({ error: message }, { status: 403 })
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

/** Datensicherung (Export, Import, R2-Dateien) */
export const requireManageBackups = requireFaehigkeit(
  canManageBackups,
  'Keine Berechtigung (System-Admin erforderlich)'
)

export function requireReadWartung(userContext: UserContext): NextResponse | null {
  if (!canReadWartung(userContext)) {
    return NextResponse.json({ error: 'Keine Berechtigung (Wartung lesen)' }, { status: 403 })
  }
  return null
}

export function requireWriteWartung(userContext: UserContext): NextResponse | null {
  if (!canWriteWartung(userContext)) {
    return NextResponse.json({ error: 'Keine Berechtigung (Wartung bearbeiten)' }, { status: 403 })
  }
  return null
}

export function requireReadOptimierung(userContext: UserContext): NextResponse | null {
  if (!canReadOptimierung(userContext)) {
    return NextResponse.json({ error: 'Keine Berechtigung (Optimierungen lesen)' }, { status: 403 })
  }
  return null
}

export function requireWriteOptimierung(userContext: UserContext): NextResponse | null {
  if (!canWriteOptimierung(userContext)) {
    return NextResponse.json({ error: 'Keine Berechtigung (Optimierungen bearbeiten)' }, { status: 403 })
  }
  return null
}
