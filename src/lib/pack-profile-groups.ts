import type { Mitreisender } from '@/lib/db/types'
import { sortMitreisendeNachRolleUndName } from '@/lib/mitreisenden-sort'
import { compareText } from '@/lib/i18n/format'

export interface PackProfileGroup {
  id: string
  name: string
  members: Mitreisender[]
}

/**
 * Eigene Reisegruppe: verknüpfter Mitreisender, sonst der standardmäßig mitgenommene Haushalt,
 * sonst die erste Gruppe am Urlaub. Keine fest verdrahtete Bestands-ID (#452) – je Team eigene Haushalte.
 */
export function resolveOwnGruppeId(
  userGruppeId: string | null | undefined,
  vacationMitreisende: Mitreisender[]
): string | null {
  if (userGruppeId) return userGruppeId
  const standard = vacationMitreisende.find((m) => m.gruppe_id && m.urlaub_standard_mitnehmen)
  if (standard?.gruppe_id) return standard.gruppe_id
  return vacationMitreisende.find((m) => m.gruppe_id)?.gruppe_id ?? null
}

export function buildPackProfileGroups(
  vacationMitreisende: Mitreisender[],
  ownGruppeId: string | null,
  ohneHaushalt: string
): { ownGroup: Mitreisender[]; otherGroups: PackProfileGroup[] } {
  const byGroup = new Map<string, { name: string; members: Mitreisender[] }>()
  for (const m of vacationMitreisende) {
    const gid = m.gruppe_id ?? 'unknown'
    const gname = m.gruppe_name ?? ohneHaushalt
    if (!byGroup.has(gid)) {
      byGroup.set(gid, { name: gname, members: [] })
    }
    byGroup.get(gid)!.members.push(m)
  }

  const ownKey = ownGruppeId ?? 'unknown'
  const ownEntry = byGroup.get(ownKey)
  const ownGroup = sortMitreisendeNachRolleUndName(ownEntry?.members ?? [])

  const otherGroups: PackProfileGroup[] = []
  for (const [id, g] of byGroup) {
    if (id === ownKey) continue
    otherGroups.push({
      id,
      name: g.name,
      members: sortMitreisendeNachRolleUndName(g.members),
    })
  }
  otherGroups.sort((a, b) => compareText(a.name, b.name))

  return { ownGroup, otherGroups }
}

/** Alle Mitreisenden nach Reisegruppe (z. B. Urlaubs-Detailseite) */
export function groupAllMitreisendeByGruppe(
  mitreisende: Mitreisender[],
  ohneHaushalt: string
): PackProfileGroup[] {
  const byGroup = new Map<string, { name: string; members: Mitreisender[] }>()
  for (const m of mitreisende) {
    const gid = m.gruppe_id ?? 'unknown'
    const gname = m.gruppe_name ?? ohneHaushalt
    if (!byGroup.has(gid)) {
      byGroup.set(gid, { name: gname, members: [] })
    }
    byGroup.get(gid)!.members.push(m)
  }

  const groups: PackProfileGroup[] = []
  for (const [id, g] of byGroup) {
    groups.push({
      id,
      name: g.name,
      members: sortMitreisendeNachRolleUndName(g.members),
    })
  }
  groups.sort((a, b) => compareText(a.name, b.name))
  return groups
}

/** Mitreisende, die im Modus „Zentral / Alle“ einbezogen werden */
export function getPackProfileScopeMitreisende(
  vacationMitreisende: Mitreisender[],
  options: {
    canSelectOtherProfiles: boolean
    ownGruppeId: string | null
    ownMitreisenderId: string | null
  }
): Mitreisender[] {
  const { canSelectOtherProfiles, ownGruppeId, ownMitreisenderId } = options
  if (!canSelectOtherProfiles) {
    return ownMitreisenderId
      ? vacationMitreisende.filter((m) => m.id === ownMitreisenderId)
      : []
  }
  if (ownGruppeId) {
    return vacationMitreisende.filter((m) => m.gruppe_id === ownGruppeId)
  }
  return ownMitreisenderId
    ? vacationMitreisende.filter((m) => m.id === ownMitreisenderId)
    : []
}

export function packProfileScopeIdSet(mitreisende: Mitreisender[]): Set<string> {
  return new Set(mitreisende.map((m) => m.id))
}

export { getVacationGruppeIds, hasMultipleVacationGroups } from '@/lib/pauschal-gruppen'
