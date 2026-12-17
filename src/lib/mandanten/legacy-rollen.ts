/**
 * Übersetzung zwischen den Rollen je Team (#402) und den Altwerten aus 1.x.
 *
 * Altwerte stehen in `users.role` (Altspalte, nur noch aus Backups von 1.x gelesen, #403),
 * `einladungen.role` (CHECK auf 'admin'/'standard'), alten JWTs und im Offline-Cache der Clients.
 */

import { isUserRole, type InvitableRole, type UserRole } from '@/lib/user-roles'

export type LegacyUserRole = 'system_admin' | 'admin' | 'standard'
export type LegacyInvitableRole = 'admin' | 'standard'

const AUS_LEGACY: Record<LegacyUserRole, UserRole> = {
  system_admin: 'owner',
  admin: 'admin',
  standard: 'member',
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
