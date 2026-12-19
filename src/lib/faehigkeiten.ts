/**
 * Fähigkeits-Funktionen (#348): Was darf jemand? – client- und server-tauglich.
 *
 * Routen und Komponenten fragen nur diese Funktionen, nicht die Rolle direkt. Die Zuordnung
 * Rolle → Fähigkeit steht ausschließlich hier (Rechte-Matrix, siehe Unit-Test). Feinere,
 * pro Mitreisendem vergebene Rechte (Wartung, Optimierung, Pauschal …) kommen aus `permissions`.
 */

import type { Personentyp } from '@/lib/db/types'
import { isAdminRole, isMemberRole, isOwnerRole, OWNER_ROLE, type UserRole } from './user-roles'
import {
  BERECHTIGUNG_CAN_EDIT_PAUSCHAL,
  BERECHTIGUNG_GEPACKT_ELTERN,
  BERECHTIGUNG_READ_OPTIMIERUNG,
  BERECHTIGUNG_READ_WARTUNG,
  BERECHTIGUNG_WRITE_OPTIMIERUNG,
  BERECHTIGUNG_WRITE_WARTUNG,
} from './berechtigungen'

/** Mindestangaben über die handelnde Person – passt auf `UserContext` (Server) und Auth-User (Client) */
export interface Akteur {
  role: UserRole
  personentyp?: Personentyp | null
  gruppeId?: string | null
  mitreisenderId?: string | null
  permissions?: readonly string[]
}

type MitRolle = Pick<Akteur, 'role'>

// --- Rollenbasierte Fähigkeiten ---------------------------------------------------------------

/** Einstellungen und Stammdaten (Ausrüstung, Kategorien, Transportmittel, Campingplätze …) */
export function canManageStammdaten(a: MitRolle): boolean {
  return isAdminRole(a.role)
}

/** Mitreisende und Benutzer verwalten (anlegen, einladen, Passwort zurücksetzen, Rolle ändern) */
export function canManageMembers(a: MitRolle): boolean {
  return isAdminRole(a.role)
}

/** Inhaber-Rechte vergeben bzw. Inhaber verwalten (Rolle/Passwort eines Inhabers) */
export function canManageOwners(a: MitRolle): boolean {
  return isOwnerRole(a.role)
}

/**
 * Rollen, die diese Person per Rollenwechsel vergeben darf: Inhaber nur durch Inhaber.
 * Gast entsteht nur über die Gast-Einladung (#406), nicht über den Rollenwechsel.
 */
export function assignableRoles(a: MitRolle): UserRole[] {
  const ohneInhaber: UserRole[] = ['admin', 'member']
  return canManageOwners(a) ? [OWNER_ROLE, ...ohneInhaber] : ohneInhaber
}

/** Darf Rolle bzw. Passwort eines Benutzers mit dieser Rolle ändern (Inhaber nur durch Inhaber) */
export function canManageUserWithRole(a: MitRolle, targetRole: UserRole): boolean {
  if (!canManageMembers(a)) return false
  return !isOwnerRole(targetRole) || canManageOwners(a)
}

/** Integrationen: Tokens, Webhooks, Kalender-Feed, Vorschau, manueller Cron */
export function canManageIntegrations(a: MitRolle): boolean {
  return isOwnerRole(a.role)
}

/** Datensicherung: Export, Import, R2-Dateien */
export function canManageBackups(a: MitRolle): boolean {
  return isOwnerRole(a.role)
}

/** Nutzung kostenpflichtiger APIs (Google, OpenRouter) einsehen (#352) */
export function canViewApiNutzung(a: MitRolle): boolean {
  return isOwnerRole(a.role)
}

/** System-Bereich der Einstellungen sichtbar (Integrationen, Datensicherung) */
/** Module des Teams ein-/ausschalten (#255) – nur der Inhaber */
export function canManageModule(a: MitRolle): boolean {
  return isOwnerRole(a.role)
}

export function canAccessSystemSettings(a: MitRolle): boolean {
  return canManageIntegrations(a) || canManageBackups(a)
}

/** Alle Urlaube sehen – ohne Teilnahme als Mitreisender */
export function canSeeAllVacations(a: MitRolle): boolean {
  return isAdminRole(a.role)
}

/** Urlaube anlegen, bearbeiten und löschen */
export function canEditVacations(a: MitRolle): boolean {
  return isAdminRole(a.role)
}

/**
 * Buchungsmails an die Import-Adresse schicken (#353): Die Login-Adressen dieser Konten
 * sind beim Buchungsmail-Import immer erlaubte Absender. Wer Urlaube bearbeitet, spielt auch Buchungen ein.
 */
export function canImportBookingMail(a: MitRolle): boolean {
  return canEditVacations(a)
}

/**
 * Offene Buchungsimporte sehen, zuordnen und verwerfen (#418): Sie enthalten Mailinhalte mit
 * Namen, Adressen und Preisen – nur für Personen, die Urlaube bearbeiten.
 */
export function canManageBookingImports(a: MitRolle): boolean {
  return canEditVacations(a)
}

/** In jeder Packliste für alle packen, abhaken und freigeben (auch pauschal und für jeden Haushalt) */
export function canPackForAll(a: MitRolle): boolean {
  return isAdminRole(a.role)
}

/** Admin-Vorschläge (Nicht-Pack-Vorschläge) sehen und bearbeiten */
export function canManageSuggestions(a: MitRolle): boolean {
  return isAdminRole(a.role)
}

/** Erhält Push-Erinnerungen zu fälligen Optimierungen */
export function canReceiveOptimierungPush(a: MitRolle): boolean {
  return isAdminRole(a.role)
}

// --- Fähigkeiten mit Personentyp / Einzelrechten ----------------------------------------------

function hat(a: Akteur, key: string): boolean {
  return a.permissions?.includes(key) ?? false
}

/** Mitglied, das als Erwachsener für die eigene Reisegruppe handeln darf */
function istErwachsenesMitglied(a: Akteur): boolean {
  return isMemberRole(a.role) && a.personentyp === 'erwachsen'
}

/** Admin: alle Profile; erwachsenes Mitglied: Gruppenmitglieder (Filter im UI/API nach Urlaub) */
export function canSelectOtherProfiles(a: Akteur): boolean {
  return isAdminRole(a.role) || istErwachsenesMitglied(a)
}

export function canEditPauschalEntries(a: Akteur): boolean {
  return isAdminRole(a.role) || hat(a, BERECHTIGUNG_CAN_EDIT_PAUSCHAL)
}

export function canReadWartung(a: Akteur): boolean {
  return isAdminRole(a.role) || hat(a, BERECHTIGUNG_READ_WARTUNG) || hat(a, BERECHTIGUNG_WRITE_WARTUNG)
}

export function canWriteWartung(a: Akteur): boolean {
  return isAdminRole(a.role) || hat(a, BERECHTIGUNG_WRITE_WARTUNG)
}

export function canReadOptimierung(a: Akteur): boolean {
  return (
    isAdminRole(a.role) || hat(a, BERECHTIGUNG_READ_OPTIMIERUNG) || hat(a, BERECHTIGUNG_WRITE_OPTIMIERUNG)
  )
}

export function canWriteOptimierung(a: Akteur): boolean {
  return isAdminRole(a.role) || hat(a, BERECHTIGUNG_WRITE_OPTIMIERUNG)
}

/** Elternkontrolle nur für Personentyp kind mit gesetztem Flag */
export function gepacktRequiresParentApproval(a: Akteur): boolean {
  if (isAdminRole(a.role)) return false
  if (a.personentyp !== 'kind') return false
  return hat(a, BERECHTIGUNG_GEPACKT_ELTERN)
}

/** Darf ein erwachsenes Mitglied Vorgemerkt für ein Kind freigeben? */
export function canConfirmVorgemerktForChild(
  a: Akteur,
  child: { personentyp: Personentyp; gruppe_id: string | null },
  childPermissions: string[]
): boolean {
  if (canPackForAll(a)) return true
  if (!istErwachsenesMitglied(a)) return false
  if (child.personentyp !== 'kind') return false
  if (!childPermissions.includes(BERECHTIGUNG_GEPACKT_ELTERN)) return false
  if (!a.gruppeId || a.gruppeId !== child.gruppe_id) return false
  return true
}

/** Pack-Zuordnung: darf die Person das Ziel-Mitreisenden-Profil bearbeiten? */
export function canEditPackProfileForMitreisender(
  a: Akteur,
  target: { id: string; personentyp: Personentyp; gruppe_id: string | null },
  vacationMitreisendeIds: string[]
): boolean {
  if (!vacationMitreisendeIds.includes(target.id)) return false
  if (canPackForAll(a)) return true
  if (istErwachsenesMitglied(a) && a.gruppeId) return target.gruppe_id === a.gruppeId
  if (isMemberRole(a.role) && a.personentyp === 'kind') return a.mitreisenderId === target.id
  return false
}

// --- Entfernen in der Packliste -----------------------------------------------------------------

/** Ein Packlisten-Eintrag aus Sicht der Entfernen-Regel */
export interface EntfernbarerEintrag {
  /** Pauschaler Eintrag (gilt für alle bzw. Gruppen, ohne Personenzeilen) */
  pauschal: boolean
  /** Zugeordnete Personen mit Stammdaten */
  mitreisende: { id: string; personentyp: Personentyp; gruppe_id: string | null }[]
}

/**
 * Zuordnung einer Person aus einem Eintrag entfernen: nur für Profile, die man bearbeiten darf
 * (Admin alle, erwachsenes Mitglied der eigene Haushalt, Kind nur sich selbst) – und immer die
 * eigene Person (wie der Packprofil-Umfang im Client, auch ohne Haushalt).
 */
export function canRemovePackAssignment(
  a: Akteur,
  target: { id: string; personentyp: Personentyp; gruppe_id: string | null },
  vacationMitreisendeIds: string[]
): boolean {
  if (canEditPackProfileForMitreisender(a, target, vacationMitreisendeIds)) return true
  return isMemberRole(a.role) && !!a.mitreisenderId && a.mitreisenderId === target.id && vacationMitreisendeIds.includes(target.id)
}

/**
 * Ganzen Eintrag löschen: Admin immer; pauschale Einträge mit `can_edit_pauschal_entries`;
 * sonst nur, wenn alle zugeordneten Personen zum eigenen Bereich gehören – Einträge anderer
 * Haushalte bleiben stehen (vorher durfte jedes Mitglied jeden Eintrag löschen).
 */
export function canDeletePackingItem(a: Akteur, item: EntfernbarerEintrag, vacationMitreisendeIds: string[]): boolean {
  if (canPackForAll(a)) return true
  if (item.pauschal) return canEditPauschalEntries(a)
  if (item.mitreisende.length === 0) return false
  return item.mitreisende.every((m) => canRemovePackAssignment(a, m, vacationMitreisendeIds))
}
