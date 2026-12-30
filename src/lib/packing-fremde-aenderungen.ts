import type { PackingItem } from '@/lib/db/types'

/**
 * Packstand-Änderungen von anderen Geräten: Eintrag → betroffene Personen.
 * `GANZER_EINTRAG` steht für gemeinsame Einträge und Haushalte.
 */
export type FremdeAenderungen = ReadonlyMap<string, ReadonlySet<string>>
export const GANZER_EINTRAG = ''

type Stand = { gepackt: boolean; gepackt_vorgemerkt?: boolean }
const stufe = (e?: Stand) => (e?.gepackt ? 2 : e?.gepackt_vorgemerkt ? 1 : 0)

/**
 * Was ändert ein Server-Stand am sichtbaren Packstand? Eigene Haken stehen schon vorher in der
 * Liste – was sich beim Übernehmen noch ändert, kommt von einem anderen Gerät.
 */
export function findeFremdeAenderungen(vorher: PackingItem[], nachher: PackingItem[]): FremdeAenderungen {
  const aenderungen = new Map<string, Set<string>>()
  if (vorher === nachher) return aenderungen
  const alt = new Map(vorher.map((i) => [i.id, i]))
  for (const neu of nachher) {
    const bisher = alt.get(neu.id)
    if (!bisher || bisher === neu) continue
    const betroffen = new Set<string>()
    if (neu.mitreisenden_typ === 'pauschal') {
      const gruppen = new Map((bisher.gruppen ?? []).map((g) => [g.gruppe_id, g]))
      if (
        stufe(bisher) !== stufe(neu) ||
        neu.gruppen?.some((g) => gruppen.has(g.gruppe_id) && stufe(gruppen.get(g.gruppe_id)) !== stufe(g))
      ) {
        betroffen.add(GANZER_EINTRAG)
      }
    } else {
      const personen = new Map((bisher.mitreisende ?? []).map((m) => [m.mitreisender_id, m]))
      for (const m of neu.mitreisende ?? []) {
        if (stufe(personen.get(m.mitreisender_id)) !== stufe(m)) betroffen.add(m.mitreisender_id)
      }
    }
    if (betroffen.size > 0) aenderungen.set(neu.id, betroffen)
  }
  return aenderungen
}
