import type { UserRole } from '@/lib/user-roles'
import type { Personentyp } from '@/lib/db/types'

/**
 * Anzeigenamen der Rollen – nur hier (#348, Vorbereitung für Übersetzungen und die
 * Umbenennung in 2.0.0). `ausfuehrlich` für Auswahllisten („Admin (Haushalt)“).
 */
const ROLLEN_NAMEN: Record<UserRole, { kurz: string; ausfuehrlich: string }> = {
  system_admin: { kurz: 'System-Admin', ausfuehrlich: 'System-Admin' },
  admin: { kurz: 'Admin', ausfuehrlich: 'Admin (Haushalt)' },
  standard: { kurz: 'Standard', ausfuehrlich: 'Standard' },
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
