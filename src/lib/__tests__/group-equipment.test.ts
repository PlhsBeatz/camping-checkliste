import { describe, expect, it } from 'vitest'
import type { Category, EquipmentItem, MainCategory } from '@/lib/db/types'
import { groupEquipmentForAddDialog } from '@/app/packliste/_lib/group-equipment'

const main = (id: string, titel: string, reihenfolge: number) =>
  ({ id, titel, reihenfolge }) as MainCategory
const cat = (id: string, titel: string, hauptkategorie_id: string, reihenfolge: number) =>
  ({ id, titel, hauptkategorie_id, reihenfolge }) as Category
const item = (id: string, was: string, kategorie_id: string) =>
  ({ id, was, kategorie_id }) as EquipmentItem

const MAINS = [main('m2', 'Küche', 2), main('m1', 'Schlafen', 1)]
const CATS = [
  cat('c3', 'Geschirr', 'm2', 1),
  cat('c1', 'Betten', 'm1', 2),
  cat('c2', 'Kissen', 'm1', 1),
]
const ITEMS = [
  item('e1', 'Schlafsack', 'c1'),
  item('e2', 'Kopfkissen', 'c2'),
  item('e3', 'Teller', 'c3'),
  item('e4', 'Ohne Kategorie', 'unbekannt'),
]

describe('groupEquipmentForAddDialog', () => {
  it('gruppiert nach Haupt- und Unterkategorie in Reihenfolge', () => {
    const groups = groupEquipmentForAddDialog(ITEMS, '', CATS, MAINS)
    expect(groups.map((g) => g.name)).toEqual(['Schlafen', 'Küche'])
    expect(groups[0]!.categories.map((c) => c.name)).toEqual(['Kissen', 'Betten'])
    expect(groups[1]!.categories[0]!.items.map((i) => i.id)).toEqual(['e3'])
  })

  it('lässt Gegenstände ohne bekannte Kategorie weg', () => {
    const ids = groupEquipmentForAddDialog(ITEMS, '', CATS, MAINS).flatMap((g) =>
      g.categories.flatMap((c) => c.items.map((i) => i.id))
    )
    expect(ids).not.toContain('e4')
  })

  it('filtert nach Suchbegriff ohne Groß-/Kleinschreibung', () => {
    const groups = groupEquipmentForAddDialog(ITEMS, 'KISSEN', CATS, MAINS)
    expect(groups).toHaveLength(1)
    expect(groups[0]!.categories[0]!.items.map((i) => i.was)).toEqual(['Kopfkissen'])
  })

  it('verändert die Hauptkategorien-Liste nicht', () => {
    const mains = [...MAINS]
    groupEquipmentForAddDialog(ITEMS, '', CATS, mains)
    expect(mains.map((m) => m.id)).toEqual(['m2', 'm1'])
  })
})
