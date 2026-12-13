import type { DatabaseSync } from 'node:sqlite'
import type { D1Database } from '@cloudflare/workers-types'
import { beforeEach, describe, expect, it } from 'vitest'
import {
  createCategory,
  createMainCategory,
  deleteCategory,
  deleteMainCategory,
  getCategoriesWithMainCategories,
  getMainCategories,
  updateCategory,
} from '@/lib/db/categories'
import {
  createTag,
  createTagKategorie,
  deleteTagKategorie,
  getEquipmentByTags,
  getTags,
  getTagsForEquipment,
  setTagsForEquipment,
  updateTag,
} from '@/lib/db/tags'
import {
  createEquipmentItem,
  deleteEquipmentItem,
  getEquipmentItem,
  getEquipmentItems,
  updateEquipmentItem,
} from '@/lib/db/equipment'
import { ImportValidationError, importEquipment, listImports, undoImport } from '@/lib/db/equipment-import'
import { createAlternativeGroup, deleteAlternativeGroup, listAlternativeGroups } from '@/lib/packing-alternatives'
import { BESTAND_MANDANT_ID as A } from '@/lib/mandanten/bestand'
import { asD1, schemaDb } from './helpers/sqlite-d1'

/** Team-Trennung von Ausrüstung, Kategorien, Tags, Alternativen und Import (#403) */
const B = 'team-b'
let raw: DatabaseSync
let db: D1Database

beforeEach(() => {
  raw = schemaDb()
  db = asD1(raw)
  raw.exec(`
    INSERT INTO mandanten (id, name) VALUES ('${B}', 'Zweites Team');
    INSERT INTO hauptkategorien (id, titel) VALUES ('h1', 'Küche');
    INSERT INTO kategorien (id, titel, hauptkategorie_id) VALUES ('k1', 'Gas', 'h1');
    INSERT INTO ausruestungsgegenstaende (id, was, kategorie_id) VALUES ('e1', 'Gasflasche', 'k1');
    INSERT INTO ausruestungsgegenstaende (id, was, kategorie_id) VALUES ('e2', 'Kocher', 'k1');
    INSERT INTO tag_kategorien (id, titel) VALUES ('tk1', 'Saison');
    INSERT INTO tags (id, titel, tag_kategorie_id) VALUES ('t1', 'Sommer', 'tk1');
    INSERT INTO ausruestungsgegenstaende_tags (gegenstand_id, tag_id) VALUES ('e1', 't1');
  `)
})

function anzahl(tabelle: string, where = '1=1'): number {
  return Number((raw.prepare(`SELECT COUNT(*) AS n FROM ${tabelle} WHERE ${where}`).get() as { n: number }).n)
}

describe('Kategorien je Team', () => {
  it('Team B sieht und ändert keine Kategorien von Team A', async () => {
    expect(await getMainCategories(db, B)).toEqual([])
    expect(await getCategoriesWithMainCategories(db, B)).toEqual([])
    expect(await updateCategory(db, B, 'k1', 'Fremd')).toBe(false)
    expect(await deleteCategory(db, B, 'k1')).toBe(false)
    expect(await deleteMainCategory(db, B, 'h1')).toBe(false)
    expect(anzahl('kategorien', "titel = 'Gas'")).toBe(1)
  })

  it('gleicher Titel in zwei Teams; Kategorie nur unter eigener Hauptkategorie', async () => {
    const hB = await createMainCategory(db, B, 'Küche')
    expect(hB).toBeTruthy()
    expect(await createCategory(db, B, 'Gas', 'h1')).toBeNull()
    const kB = await createCategory(db, B, 'Gas', hB!)
    expect(kB).toBeTruthy()
    expect(raw.prepare(`SELECT mandant_id FROM kategorien WHERE id = ?`).get(kB!)).toEqual({ mandant_id: B })
    // Verschieben unter eine fremde Hauptkategorie scheitert
    expect(await updateCategory(db, B, kB!, 'Gas', 'h1')).toBe(false)
    expect((await getMainCategories(db, A)).map((h) => h.id)).toEqual(['h1'])
  })
})

describe('Tags je Team', () => {
  it('Team B sieht keine Tags und kann keine fremden zuordnen', async () => {
    expect(await getTags(db, B)).toEqual([])
    expect(await createTag(db, B, 'Winter', 'tk1', 0)).toBeNull()
    expect(await updateTag(db, B, 't1', 'Fremd', 'tk1', 0)).toBe(false)
    expect(await deleteTagKategorie(db, B, 'tk1')).toBe(false)
    expect(anzahl('tags')).toBe(1)
    expect(await getEquipmentByTags(db, B, ['t1'], true)).toEqual([])
  })

  it('setTagsForEquipment ignoriert fremde Gegenstände und Tags', async () => {
    const tkB = await createTagKategorie(db, B, 'Saison', 0)
    const tB = await createTag(db, B, 'Sommer', tkB!, 0)
    // fremder Gegenstand: nichts angelegt
    await setTagsForEquipment(db, B, 'e1', [tB!])
    expect(await getTagsForEquipment(db, A, 'e1')).toHaveLength(1)
    expect(anzahl('ausruestungsgegenstaende_tags', `tag_id = '${tB}'`)).toBe(0)
    // eigener Gegenstand von A mit fremdem Tag aus B: wird nicht zugeordnet
    await setTagsForEquipment(db, A, 'e1', ['t1', tB!])
    expect((await getTagsForEquipment(db, A, 'e1')).map((t) => t.id)).toEqual(['t1'])
  })
})

describe('Ausrüstung je Team', () => {
  it('Team B sieht, ändert und löscht keine Gegenstände von Team A', async () => {
    expect(await getEquipmentItems(db, B)).toEqual([])
    expect(await getEquipmentItem(db, B, 'e1')).toBeNull()
    expect(await updateEquipmentItem(db, B, 'e1', { was: 'Fremd' })).toBeNull()
    expect(await deleteEquipmentItem(db, B, 'e1')).toBe(false)
    expect((await getEquipmentItem(db, A, 'e1'))?.was).toBe('Gasflasche')
  })

  it('anlegen nur mit Kategorie des eigenen Teams', async () => {
    expect(await createEquipmentItem(db, B, { was: 'Topf', kategorie_id: 'k1' })).toBeNull()
    const hB = await createMainCategory(db, B, 'Küche')
    const kB = await createCategory(db, B, 'Kochen', hB!)
    const item = await createEquipmentItem(db, B, { was: 'Topf', kategorie_id: kB! })
    expect(item?.was).toBe('Topf')
    expect(raw.prepare(`SELECT mandant_id FROM ausruestungsgegenstaende WHERE id = ?`).get(item!.id)).toEqual({
      mandant_id: B,
    })
    // Verschieben in eine fremde Kategorie scheitert
    expect(await updateEquipmentItem(db, B, item!.id, { kategorie_id: 'k1' })).toBeNull()
  })
})

describe('Alternativ-Gruppen je Team', () => {
  it('nur aus eigenen Gegenständen; fremde Gruppen unsichtbar und unlöschbar', async () => {
    expect(await createAlternativeGroup(db, B, ['e1', 'e2'])).toBeNull()
    const g = await createAlternativeGroup(db, A, ['e1', 'e2'], 'Kochen')
    expect(g?.items).toHaveLength(2)
    expect(await listAlternativeGroups(db, B)).toEqual([])
    expect(await deleteAlternativeGroup(db, B, g!.id)).toBe(false)
    expect(await listAlternativeGroups(db, A)).toHaveLength(1)
  })
})

describe('Import je Team', () => {
  it('fremde Verweise gelten als unbekannt, Protokoll und Rückgängig je Team', async () => {
    await expect(
      importEquipment(
        db,
        B,
        {
          quelle: 'test',
          newHauptkategorien: [],
          newKategorien: [],
          newTransportmittel: [],
          newTags: [],
          create: [{ was: 'Topf', kategorie: { id: 'k1' } }],
          update: [],
        },
        null
      )
    ).rejects.toBeInstanceOf(ImportValidationError)

    const result = await importEquipment(
      db,
      B,
      {
        quelle: 'test',
        newHauptkategorien: [{ titel: 'Küche' }],
        newKategorien: [{ titel: 'Gas', hauptkategorie: { ref: 0 } }],
        newTransportmittel: [],
        newTags: [{ titel: 'Sommer' }],
        create: [{ was: 'Topf', kategorie: { ref: 0 }, tags: [{ ref: 0 }] }],
        update: [],
      },
      null
    )
    // Gleiche Titel wie in Team A, aber eigene Zeilen in Team B
    expect(result).toMatchObject({ created: 1, newHauptkategorien: 1, newKategorien: 1, newTags: 1 })
    expect(anzahl('hauptkategorien', `mandant_id = '${B}'`)).toBe(1)
    expect(anzahl('ausruestungsgegenstaende_tags', `mandant_id = '${B}'`)).toBe(1)
    expect(await listImports(db, A)).toEqual([])
    expect(await undoImport(db, A, result.importId)).toBeNull()

    expect(await undoImport(db, B, result.importId)).toMatchObject({ deleted: 1 })
    expect(anzahl('hauptkategorien', `mandant_id = '${B}'`)).toBe(0)
    expect(anzahl('ausruestungsgegenstaende', `mandant_id = '${A}'`)).toBe(2)
  })
})
