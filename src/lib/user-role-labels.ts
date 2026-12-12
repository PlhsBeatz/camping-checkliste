import type { UserRole } from '@/lib/user-roles'
import type { Personentyp } from '@/lib/db/types'

/**
 * Anzeigenamen der Rollen – nur hier (#348; Begriffe im Glossar, seit #402 je Team).
 * `ausfuehrlich` für Auswahllisten.
 */
const ROLLEN_NAMEN: Record<UserRole, { kurz: string; ausfuehrlich: string }> = {
  owner: { kurz: 'Inhaber', ausfuehrlich: 'Inhaber (alle Rechte im Team)' },
  admin: { kurz: 'Admin', ausfuehrlich: 'Admin (verwaltet das Team)' },
  member: { kurz: 'Mitglied', ausfuehrlich: 'Mitglied' },
  guest: { kurz: 'Gast', ausfuehrlich: 'Gast (nur gemeinsame Urlaube)' },
}

export function userRoleLabel(
  role: UserRole | null | undefined,
  opts: { ausfuehrlich?: boolean } = {}
): string {
  if (!role) return ''
  const namen = ROLLEN_NAMEN[role]
  if (!namen) return role
  return opts.ausfuehrlich ? namen.ausfuehrlich : namen.kurz
}

export function personentypLabel(typ: Personentyp | null | undefined): string {
  if (typ === 'kind') return 'Kind'
  return 'Erwachsen'
}
