import type { Mitreisender } from '@/lib/db/types'
import { isAdminRole, type UserRole } from '@/lib/user-roles'
import { compareText } from '@/lib/i18n/format'

/**
 * Reihenfolge: System/Admin → Kind (Personentyp) → Standard mit Konto → ohne Account
 */
export function mitreisendenAnzeigeGruppe(
  person: Partial<Pick<Mitreisender, 'user_id' | 'user_role' | 'personentyp'>> | null | undefined
): number {
  if (!person) return 4
  if (person.user_role && isAdminRole(person.user_role)) return 0
  if (person.personentyp === 'kind') return 1
  const verknuepft = !!(person.user_id && String(person.user_id).trim())
  if (!verknuepft) return 3
  return 2
}

export function sortMitreisendeNachRolleUndName<
  T extends {
    name: string
    user_id?: string | null
    user_role?: UserRole | null
    personentyp?: Mitreisender['personentyp']
  },
>(rows: readonly T[]): T[] {
  return [...rows].sort((a, b) => {
    const g = mitreisendenAnzeigeGruppe(a) - mitreisendenAnzeigeGruppe(b)
    if (g !== 0) return g
    return compareText(a.name, b.name)
  })
}

export function sortMitreisendenZeilenNachStammdaten<T extends { id: string; name: string }>(
  zeilen: readonly T[],
  stammdaten: readonly Mitreisender[]
): T[] {
  const byId = new Map(stammdaten.map((m) => [m.id, m]))
  return [...zeilen].sort((a, b) => {
    const g = mitreisendenAnzeigeGruppe(byId.get(a.id)) - mitreisendenAnzeigeGruppe(byId.get(b.id))
    if (g !== 0) return g
    return compareText(a.name, b.name)
  })
}
