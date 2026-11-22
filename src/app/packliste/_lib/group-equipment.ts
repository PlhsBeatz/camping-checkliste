import type { Category, EquipmentItem, MainCategory } from '@/lib/db/types'

export type EquipmentGroup = {
  id: string
  name: string
  order: number
  categories: { id: string; name: string; items: EquipmentItem[] }[]
}

/**
 * Ausrüstung für den Dialog „Gegenstände hinzufügen“: nach Suchbegriff filtern und nach
 * Haupt- und Unterkategorie gruppieren (jeweils nach `reihenfolge`). Gegenstände ohne
 * bekannte Kategorie fallen heraus.
 */
export function groupEquipmentForAddDialog(
  available: EquipmentItem[],
  searchTerm: string,
  categories: Category[],
  mainCategories: MainCategory[]
): EquipmentGroup[] {
  const needle = searchTerm.toLowerCase()
  const filtered = needle
    ? available.filter((item) => item.was.toLowerCase().includes(needle))
    : available

  const mainCategoryGroups: Record<string, Record<string, EquipmentItem[]>> = {}
  for (const item of filtered) {
    const category = categories.find((c) => c.id === item.kategorie_id)
    if (!category) continue
    const mainCategory = mainCategories.find((mc) => mc.id === category.hauptkategorie_id)
    if (!mainCategory) continue
    const byCategory = (mainCategoryGroups[mainCategory.titel] ??= {})
    const list = (byCategory[category.titel] ??= [])
    list.push(item)
  }

  return [...mainCategories]
    .filter((mc) => mainCategoryGroups[mc.titel])
    .sort((a, b) => (a.reihenfolge || 0) - (b.reihenfolge || 0))
    .map((mc) => {
      const mainCatGroup = mainCategoryGroups[mc.titel]!
      return {
        id: mc.id,
        name: mc.titel,
        order: mc.reihenfolge || 0,
        categories: categories
          .filter((c) => c.hauptkategorie_id === mc.id && mainCatGroup[c.titel])
          .sort((a, b) => (a.reihenfolge || 0) - (b.reihenfolge || 0))
          .map((c) => ({ id: c.id, name: c.titel, items: mainCatGroup[c.titel]! })),
      }
    })
}
