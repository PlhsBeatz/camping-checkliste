/**
 * Sichtbarkeits-Filter der Packliste je Profil (#245).
 */
import type { PackingItem as DBPackingItem } from '@/lib/db/types'
import {
  passesBaseVisibleFilters,
  passesProfileScopeFilters,
  type ProfileScopeFilterOpts,
} from '@/lib/packlist-visibility'

export type VisibleItemsFilterOpts = ProfileScopeFilterOpts & {
  listDisplayMode: 'alles' | 'packliste';
  abreiseDatum?: string | null;
  /** Aktuell/zukünftig: Ausgemustert trotz Packlisten-Filter sichtbar halten */
  keepAusgemustertVisible?: boolean;
};

export function filterVisibleItemsForProfile(
  items: DBPackingItem[],
  selectedProfile: string | null,
  opts: VisibleItemsFilterOpts
): DBPackingItem[] {
  return items.filter((item) => {
    if (!passesBaseVisibleFilters(item, opts)) return false;
    return passesProfileScopeFilters(item, selectedProfile, opts);
  });
}

/** Nur personenbezogene Einträge (ohne Pauschal) für eine Person im Profil */
export function filterPersonAssignedItems(
  profileVisible: DBPackingItem[],
  personId: string
): DBPackingItem[] {
  return profileVisible.filter(
    (item) =>
      item.mitreisenden_typ !== 'pauschal' &&
      item.mitreisende?.some((m) => m.mitreisender_id === personId)
  );
}
