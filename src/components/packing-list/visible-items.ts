/**
 * Sichtbarkeits-Filter der Packliste je Profil (#245).
 */
import type { PackingItem as DBPackingItem } from '@/lib/db/types'
import {
  getTodayLocalYmd,
  passesAbreiseFilter,
  passesBaseVisibleFilters,
  passesDauerausstattungFilter,
  passesProfileScopeFilters,
  toPacklistYYYYMMDD,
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

/**
 * Einträge, die im Profil erst am Abreisetag auf die Liste kommen – für den Hinweis am Ende der
 * Hauptkategorie. Nach dem Abreisetag leer: Dann kommt nichts mehr dazu.
 */
export function filterAbreisetagItems(
  items: DBPackingItem[],
  selectedProfile: string | null,
  opts: VisibleItemsFilterOpts
): DBPackingItem[] {
  const abreise = opts.abreiseDatum ? toPacklistYYYYMMDD(opts.abreiseDatum) : '';
  if (!abreise || getTodayLocalYmd() >= abreise) return [];
  return items.filter(
    (item) =>
      !passesAbreiseFilter(item, opts.abreiseDatum) &&
      passesDauerausstattungFilter(item, opts.listDisplayMode, opts) &&
      passesProfileScopeFilters(item, selectedProfile, opts)
  );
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
