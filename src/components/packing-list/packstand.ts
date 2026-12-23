/**
 * Packstand (gepackt / gesamt) der Packliste je Profil (#508).
 * Eine Zählweise für Fortschrittsbalken und Packprofil-Karten.
 */
import type { Mitreisender, PackingItem } from '@/lib/db/types'
import {
  filterVisibleItemsForProfile,
  type VisibleItemsFilterOpts,
} from '@/components/packing-list/visible-items'

export type Packstand = { gepackt: number; gesamt: number }

export type PackstandOpts = {
  /** Erwachsene: nur bestätigt zählt; Kinder/Gäste: vorgemerkt zählt mit */
  nurBestaetigt: boolean
  multiGroupActive: boolean
  /** Profil „Alle“: nur diese Personen zählen; ohne Angabe alle */
  alleScopeIds?: Set<string> | null
}

/**
 * Zählt bereits gefilterte Einträge. Im Profil einer Person nur, was ihr zugeordnet ist;
 * im Profil „Alle“ jede Person einzeln, dazu die gemeinsamen Einträge.
 */
export function zaehlePackstand(
  sichtbar: PackingItem[],
  profil: string | null,
  { nurBestaetigt, multiGroupActive, alleScopeIds }: PackstandOpts
): Packstand {
  const stand: Packstand = { gepackt: 0, gesamt: 0 }
  const zaehle = (e: { gepackt: boolean; gepackt_vorgemerkt?: boolean }) => {
    stand.gesamt += 1
    if (e.gepackt || (!nurBestaetigt && e.gepackt_vorgemerkt)) stand.gepackt += 1
  }
  for (const item of sichtbar) {
    if (item.mitreisenden_typ === 'pauschal') {
      if (profil) continue
      const modus = item.pauschal_gruppen_modus ?? 'einmal'
      if (multiGroupActive && (modus === 'pro_gruppe' || modus === 'ausgewaehlte_gruppen')) {
        item.gruppen?.forEach(zaehle)
      } else {
        zaehle(item)
      }
      continue
    }
    for (const m of item.mitreisende ?? []) {
      if (profil ? m.mitreisender_id === profil : !alleScopeIds || alleScopeIds.has(m.mitreisender_id)) {
        zaehle(m)
      }
    }
  }
  return stand
}

export type Packstaende = { alle: Packstand; personen: Record<string, Packstand> }

/** Packstand für „Alle“ und jede Person, mit denselben Filtern wie die Liste. */
export function berechnePackstaende(
  items: PackingItem[],
  personen: Mitreisender[],
  alleScope: Mitreisender[],
  filter: Omit<VisibleItemsFilterOpts, 'vacationMitreisende' | 'alleScopeIds'> & {
    vacationMitreisende: Mitreisender[]
  },
  nurBestaetigt: boolean
): Packstaende {
  const { vacationMitreisende } = filter
  const multiGroupActive = !!filter.multiGroupActive
  const alleScopeIds =
    alleScope.length >= vacationMitreisende.length && vacationMitreisende.length > 0
      ? null
      : new Set(alleScope.map((m) => m.id))
  return {
    alle: zaehlePackstand(
      filterVisibleItemsForProfile(items, null, { ...filter, vacationMitreisende: alleScope, alleScopeIds }),
      null,
      { nurBestaetigt, multiGroupActive, alleScopeIds }
    ),
    personen: Object.fromEntries(
      personen.map((p) => [
        p.id,
        zaehlePackstand(filterVisibleItemsForProfile(items, p.id, filter), p.id, { nurBestaetigt, multiGroupActive }),
      ])
    ),
  }
}
