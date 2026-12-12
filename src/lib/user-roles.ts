/**
 * Rollen je Team (Mandant) — client- und server-tauglich (ohne next/headers).
 *
 * Seit #402 hängt die Rolle an der Mitgliedschaft (`mandant_mitglieder.rolle`), nicht mehr am
 * Benutzer. Rollen nur hier und in `faehigkeiten.ts` prüfen (#348); Routen und Komponenten fragen
 * Fähigkeiten ab. Anzeigenamen in `user-role-labels.ts`, Altwerte in `mandanten/legacy-rollen.ts`.
 */

/** Alle Rollen, absteigend nach Rechten */
export const USER_ROLES = ['owner', 'admin', 'member', 'guest'] as const

export type UserRole = (typeof USER_ROLES)[number]

/** Rollen mit Verwaltungsrechten im Team (auch für SQL-Filter) */
export const ADMIN_ROLES: readonly UserRole[] = ['admin', 'owner']

/** Rollen, die per Einladung vergeben werden können (Inhaber nur über Rollenwechsel, Gast mit #406) */
export const INVITABLE_ROLES = ['member', 'admin'] as const satisfies readonly UserRole[]

export type InvitableRole = (typeof INVITABLE_ROLES)[number]

/** Vorauswahl beim Einladen */
export const DEFAULT_INVITE_ROLE: InvitableRole = 'member'

/** Rolle des ersten Benutzers (Bootstrap) und mit allen Rechten im Team */
export const OWNER_ROLE: UserRole = 'owner'

/** Rolle ohne Verwaltungsrechte */
export const MEMBER_ROLE: UserRole = 'member'

/** Rolle für Mitreisende aus einem anderen Team (Regeln in #406, Plan §2.1) */
export const GUEST_ROLE: UserRole = 'guest'

export function isUserRole(value: unknown): value is UserRole {
  return typeof value === 'string' && (USER_ROLES as readonly string[]).includes(value)
}

export function isAdminRole(role: UserRole): boolean {
  return ADMIN_ROLES.includes(role)
}

export function isOwnerRole(role: UserRole): boolean {
  return role === OWNER_ROLE
}

export function isMemberRole(role: UserRole): boolean {
  return role === MEMBER_ROLE
}

export function isGuestRole(role: UserRole): boolean {
  return role === GUEST_ROLE
}

/** Angemeldeter Benutzer im aktiven Team (Client: `/api/auth/me`, Offline-Cache) */
export interface SessionUser {
  id: string
  email: string
  /** Rolle im aktiven Team */
  role: UserRole
  /** Verknüpfter Mitreisender im aktiven Team */
  mitreisender_id: string | null
}
