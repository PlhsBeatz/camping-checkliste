/**
 * Nur-Lese-Darstellung einer Packliste (#257) – gemeinsam für Druckansicht und Teilen-Link.
 * Bewusst schmal: keine IDs, Gewichte, Transport- oder Gruppeninterna.
 */
import type { PackingItem, Vacation } from '@/lib/db/types'

export interface ReadonlyPacklisteItem {
  was: string
  anzahl: number
  gepackt: boolean
  bemerkung: string | null
  /** Namen der zugeordneten Mitreisenden (leer bei pauschalen Einträgen) */
  personen: { name: string; gepackt: boolean }[]
}

export interface ReadonlyPacklisteGroup {
  hauptkategorie: string
  kategorien: { kategorie: string; items: ReadonlyPacklisteItem[] }[]
}

export interface ReadonlyPackliste {
  titel: string
  startdatum: string
  enddatum: string
  groups: ReadonlyPacklisteGroup[]
  total: number
  gepackt: number
}

/** Eintrag gilt als gepackt, wenn alle zugeordneten Personen (bzw. der pauschale Eintrag) gepackt sind. */
export function isReadonlyItemPacked(item: PackingItem): boolean {
  const personen = item.mitreisende ?? []
  if (item.mitreisenden_typ !== 'pauschal' && personen.length > 0) {
    return personen.every((p) => p.gepackt)
  }
  return Boolean(item.gepackt)
}

export function toReadonlyPackliste(
  vacation: Pick<Vacation, 'titel' | 'startdatum' | 'enddatum'>,
  items: PackingItem[]
): ReadonlyPackliste {
  const sorted = items
    .map((item, index) => ({ item, index }))
    .sort(
      (a, b) =>
        (a.item.orderHk ?? 9999) - (b.item.orderHk ?? 9999) ||
        (a.item.orderK ?? 9999) - (b.item.orderK ?? 9999) ||
        a.index - b.index
    )
    .map((x) => x.item)

  const groups: ReadonlyPacklisteGroup[] = []
  const groupByHk = new Map<string, ReadonlyPacklisteGroup>()
  let packedCount = 0

  for (const item of sorted) {
    const hk = item.hauptkategorie?.trim() || 'Sonstiges'
    const k = item.kategorie?.trim() || 'Sonstiges'
    let group = groupByHk.get(hk)
    if (!group) {
      group = { hauptkategorie: hk, kategorien: [] }
      groupByHk.set(hk, group)
      groups.push(group)
    }
    let kat = group.kategorien.find((c) => c.kategorie === k)
    if (!kat) {
      kat = { kategorie: k, items: [] }
      group.kategorien.push(kat)
    }
    const gepackt = isReadonlyItemPacked(item)
    if (gepackt) packedCount++
    kat.items.push({
      was: item.was,
      anzahl: item.anzahl,
      gepackt,
      bemerkung: item.bemerkung?.trim() || null,
      personen:
        item.mitreisenden_typ === 'pauschal'
          ? []
          : (item.mitreisende ?? []).map((p) => ({
              name: p.mitreisender_name,
              gepackt: Boolean(p.gepackt),
            })),
    })
  }

  return {
    titel: vacation.titel,
    startdatum: vacation.startdatum,
    enddatum: vacation.enddatum,
    groups,
    total: sorted.length,
    gepackt: packedCount,
  }
}
