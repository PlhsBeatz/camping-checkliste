/**
 * Nutzerrollen — client- und server-tauglich (ohne next/headers).
 *
 * Rollen nur hier und in `faehigkeiten.ts` prüfen (#348). Routen und Komponenten fragen
 * Fähigkeiten ab (`canManageIntegrations` …), nicht die Rolle selbst – in 2.0.0 werden die
 * Rollen je Mandant umbenannt (standard → member, system_admin → owner), dann ändern sich
 * nur diese beiden Dateien und die Anzeigenamen in `user-role-labels.ts`.
 */

/** Alle Rollen, absteigend nach Rechten */
export const USER_ROLES = ['system_admin', 'admin', 'standard'] as const

export type UserRole = (typeof USER_ROLES)[number]

/** Rollen mit Haushalts-Admin-Rechten (auch für SQL-Filter) */
export const ADMIN_ROLES: readonly UserRole[] = ['admin', 'system_admin']

/** Rollen, die per Einladung vergeben werden können (Inhaber nur über Rollenwechsel) */
export const INVITABLE_ROLES = ['standard', 'admin'] as const satisfies readonly UserRole[]

export type InvitableRole = (typeof INVITABLE_ROLES)[number]

/** Vorauswahl beim Einladen */
export const DEFAULT_INVITE_ROLE: InvitableRole = 'standard'

/** Rolle des ersten Benutzers (Bootstrap) */
export const OWNER_ROLE: UserRole = 'system_admin'

/** Rolle ohne Admin-Rechte (Mitglied des Haushalts) */
export const MEMBER_ROLE: UserRole = 'standard'

export function isAdminRole(role: UserRole): boolean {
  return ADMIN_ROLES.includes(role)
}

export function isSystemAdminRole(role: UserRole): boolean {
  return role === OWNER_ROLE
}

export function isMemberRole(role: UserRole): boolean {
  return role === MEMBER_ROLE
}

export interface SessionUser {
  id: string
  email: string
  role: UserRole
  mitreisender_id: string | null
}
