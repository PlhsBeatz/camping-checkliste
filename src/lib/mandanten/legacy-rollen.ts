/**
 * Übersetzung zwischen den Rollen je Team (#402) und den Altwerten aus 1.x.
 *
 * Altwerte stehen noch in `users.role` (Spiegel für das Bestands-Team, Rücksprung auf 1.8.x),
 * `einladungen.role` (CHECK auf 'admin'/'standard'), alten JWTs und im Offline-Cache der Clients.
 * Entfällt mit dem Aufräumen am Ende von #403.
 */

import { isUserRole, type InvitableRole, type UserRole } from '@/lib/user-roles'

export type LegacyUserRole = 'system_admin' | 'admin' | 'standard'
export type LegacyInvitableRole = 'admin' | 'standard'

const NACH_LEGACY: Record<UserRole, LegacyUserRole> = {
  owner: 'system_admin',
  admin: 'admin',
  member: 'standard',
  // Gäste gibt es in 1.x nicht; ohne Verwaltungsrechte am nächsten an „standard“
  guest: 'standard',
}

const AUS_LEGACY: Record<LegacyUserRole, UserRole> = {
  system_admin: 'owner',
  admin: 'admin',
  standard: 'member',
}

/** Wert für `users.role` (Spiegel) */
export function toLegacyUserRole(role: UserRole): LegacyUserRole {
  return NACH_LEGACY[role]
}

/** Wert für `einladungen.role` */
export function toLegacyInvitableRole(role: InvitableRole): LegacyInvitableRole {
  return role === 'admin' ? 'admin' : 'standard'
}

/**
 * Neue Rolle aus einem neuen oder alten Wert (z. B. Offline-Cache von 1.x, Einladung).
 * Unbekannte Werte → `null` (keine Rechte).
 */
export function normalizeUserRole(value: unknown): UserRole | null {
  if (isUserRole(value)) return value
  if (typeof value === 'string' && value in AUS_LEGACY) return AUS_LEGACY[value as LegacyUserRole]
  return null
}

/** Rolle einer Einladung (`einladungen.role`) */
export function invitableRoleFromLegacy(value: string): InvitableRole {
  return value === 'admin' ? 'admin' : 'member'
}
