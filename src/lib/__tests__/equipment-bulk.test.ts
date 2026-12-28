import type { DatabaseSync } from 'node:sqlite'
import type { D1Database } from '@cloudflare/workers-types'
import { beforeEach, describe, expect, it } from 'vitest'
import {
  anzahlMitGesperrtenFeldern,
  applyBulkEquipmentPatch,
  bulkEquipmentVorgaben,
  festInstalliertOhneTransport,
  inTeile,
  type BulkEquipmentPatch,
} from '@/lib/bulk-equipment'
import {
  BulkEquipmentError,
  GELEERTE_VERWEISE,
  GESICHERTE_TABELLEN,
  bulkDeleteEquipment,
  bulkRestoreEquipment,
  bulkUpdateEquipment,
} from '@/lib/db/equipment-bulk'
import { getEquipmentItems } from '@/lib/db/equipment'
import { getAllTagsForEquipment } from '@/lib/db/tags'
import type { EquipmentItem, Tag } from '@/lib/db/types'
import { todayInAppTimezone } from '@/lib/app-timezone'
import { BESTAND_MANDANT_ID as A } from '@/lib/mandanten/bestand'
import { asD1, schemaDb } from './helpers/sqlite-d1'

const B = 'team-b'
let raw: DatabaseSync
let db: D1Database

beforeEach(() => {
  raw = schemaDb()
  db = asD1(raw)
  raw.exec(`
    INSERT INTO mandanten (id, name) VALUES ('${B}', 'Zweites Team');
    INSERT INTO hauptkategorien (id, titel) VALUES ('h1', 'Küche');
    INSERT INTO kategorien (id, titel, hauptkategorie_id) VALUES ('k1', 'Gas', 'h1'), ('k2', 'Kochen', 'h1');
    INSERT INTO transportmittel (id, name, zul_gesamtgewicht, eigengewicht) VALUES ('w1', 'Wohnwagen', 1500, 1000);
    INSERT INTO tag_kategorien (id, titel) VALUES ('tk1', 'Saison');
    INSERT INTO tags (id, titel, tag_kategorie_id) VALUES ('t1', 'Sommer', 'tk1'), ('t2', 'Winter', 'tk1');
    INSERT INTO mitreisende (id, name) VALUES ('m1', 'Alex'), ('m2', 'Kim');
    INSERT INTO ausruestungsgegenstaende
      (id, was, kategorie_id, transport_id, einzelgewicht, details, status, is_standard, mitreisenden_typ, ausgemustert_am, mengenregel)
    VALUES
      ('e1', 'Kocher', 'k1', 'w1', 1.5, 'mit "Haube"', 'Normal', 1, 'ausgewaehlte', NULL, '{"typ":"pro_tag","pro_tag":1}'),
      ('e2', 'Topf', 'k1', NULL, 0.5, NULL, 'Normal', 0, 'alle', NULL, NULL),
      ('alt', 'Alter Topf', 'k1', NULL, 0.5, NULL, 'Ausgemustert', 0, 'alle', '2025-05-05', NULL),
      ('fest', 'Markise', 'k1', 'w1', 20, NULL, 'Fest Installiert', 1, 'pauschal', NULL, NULL);
    INSERT INTO ausruestungsgegenstaende_tags (gegenstand_id, tag_id) VALUES ('e1', 't1');
    INSERT INTO ausruestungsgegenstaende_links (id, gegenstand_id, url) VALUES ('l1', 'e1', 'https://example.test');
    INSERT INTO ausruestungsgegenstaende_standard_mitreisende (gegenstand_id, mitreisender_id) VALUES ('e1', 'm1');
    INSERT INTO urlaube (id, titel, startdatum, enddatum) VALUES
      ('u-alt', 'Früher', '2020-01-01', '2020-01-10'), ('u-neu', 'Bald', '2999-01-01', '2999-01-10');
    INSERT INTO packlisten (id, urlaub_id) VALUES ('p-alt', 'u-alt'), ('p-neu', 'u-neu');
    INSERT INTO packlisten_eintraege (id, packliste_id, gegenstand_id, anzahl, gepackt, bemerkung) VALUES
      ('pe-alt', 'p-alt', 'e1', 1, 1, NULL), ('pe-neu', 'p-neu', 'e1', 2, 1, 'oben');
    INSERT INTO packlisten_eintrag_mitreisende (packlisten_eintrag_id, mitreisender_id, gepackt, anzahl) VALUES ('pe-neu', 'm1', 1, 3);
    INSERT INTO faelligkeiten (id, name, equipment_id) VALUES ('f1', 'Gasprüfung', 'e1'), ('f-alt', 'Alt', 'alt');
    INSERT INTO ausruestung_alternativgruppen (id) VALUES ('g1');
    INSERT INTO ausruestung_alternativgruppe_items (gruppe_id, gegenstand_id, option_index) VALUES ('g1', 'e1', 0), ('g1', 'e2', 1);
  `)
})

const zeile = (id: string) =>
  raw.prepare('SELECT * FROM ausruestungsgegenstaende WHERE id = ?').get(id) as Record<string, unknown>
const alle = (sql: string) => raw.prepare(sql).all()
const tagsVon = (id: string) =>
  (raw.prepare('SELECT tag_id FROM ausruestungsgegenstaende_tags WHERE gegenstand_id = ? ORDER BY tag_id').all(id) as {
    tag_id: string
  }[]).map((t) => t.tag_id)

async function itemsMitTags(): Promise<EquipmentItem[]> {
  const items = await getEquipmentItems(db, A)
  const tags = await getAllTagsForEquipment(db, A)
  return items.map((i) => ({ ...i, tags: tags.get(i.id) ?? [] }))
}

describe('Mehrere Gegenstände ändern', () => {
  it('ändert nur gewählte Felder', async () => {
    const vorher = zeile('e1')
    expect(await bulkUpdateEquipment(db, A, ['e1', 'e2'], { kategorie_id: 'k2' })).toBe(2)
    expect({ ...zeile('e1'), updated_at: '' }).toEqual({ ...vorher, kategorie_id: 'k2', updated_at: '' })
    expect(zeile('e2').kategorie_id).toBe('k2')
    expect(zeile('alt').kategorie_id).toBe('k1')
    expect(tagsVon('e1')).toEqual(['t1'])
  })

  it('gesperrte Felder ausgemusterter und fest installierter Gegenstände bleiben unverändert', async () => {
    await bulkUpdateEquipment(db, A, ['e2', 'alt', 'fest'], {
      kategorie_id: 'k2',
      is_standard: false,
      erst_abreisetag_gepackt: true,
      mitreisenden_typ: 'ausgewaehlte',
      standard_mitreisende: ['m2'],
      tags_add: ['t2'],
    })
    expect(zeile('e2')).toMatchObject({ kategorie_id: 'k2', erst_abreisetag_gepackt: 1, mitreisenden_typ: 'ausgewaehlte' })
    expect(zeile('alt')).toMatchObject({ kategorie_id: 'k2', erst_abreisetag_gepackt: 1, mitreisenden_typ: 'alle' })
    expect(zeile('fest')).toMatchObject({ kategorie_id: 'k2', is_standard: 1, erst_abreisetag_gepackt: 0, mitreisenden_typ: 'pauschal' })
    expect([tagsVon('e2'), tagsVon('alt'), tagsVon('fest')]).toEqual([['t2'], [], []])
    expect(alle('SELECT gegenstand_id AS g, mitreisender_id AS m FROM ausruestungsgegenstaende_standard_mitreisende ORDER BY g')).toEqual([
      { g: 'e1', m: 'm1' },
      { g: 'e2', m: 'm2' },
    ])
  })

  it('Tags hinzufügen und entfernen lässt andere stehen', async () => {
    await bulkUpdateEquipment(db, A, ['e1', 'e2'], { tags_add: ['t2'] })
    expect([tagsVon('e1'), tagsVon('e2')]).toEqual([['t1', 't2'], ['t2']])
    await bulkUpdateEquipment(db, A, ['e1', 'e2'], { tags_remove: ['t2'] })
    expect([tagsVon('e1'), tagsVon('e2')]).toEqual([['t1'], []])
  })

  it('Ausmustern setzt Datum, Standard und Tags zurück; Fälligkeiten nur auf Wunsch archiviert', async () => {
    await bulkUpdateEquipment(db, A, ['e1', 'alt'], { status: 'Ausgemustert' }, { faelligkeitenArchivieren: true })
    expect(zeile('e1')).toMatchObject({ status: 'Ausgemustert', ausgemustert_am: todayInAppTimezone(), is_standard: 0 })
    expect(zeile('alt').ausgemustert_am).toBe('2025-05-05')
    expect(tagsVon('e1')).toEqual([])
    // „alt“ war schon ausgemustert – dessen Fälligkeit bleibt
    expect(alle('SELECT id, is_archived AS a FROM faelligkeiten ORDER BY id')).toEqual([{ id: 'f-alt', a: 0 }, { id: 'f1', a: 1 }])
    await bulkUpdateEquipment(db, A, ['e1'], { status: 'Normal' })
    expect(zeile('e1').ausgemustert_am).toBeNull()
  })

  it('fest installiert nur mit Transportmittel – sonst bleibt alles unverändert', async () => {
    await expect(bulkUpdateEquipment(db, A, ['e1', 'e2'], { status: 'Fest Installiert' })).rejects.toThrow(BulkEquipmentError)
    await expect(bulkUpdateEquipment(db, A, ['e2', 'fest'], { transport_id: null })).rejects.toThrow(BulkEquipmentError)
    expect(zeile('e1').status).toBe('Normal')
    await bulkUpdateEquipment(db, A, ['e1', 'e2'], { status: 'Fest Installiert', transport_id: 'w1' })
    expect(zeile('e1')).toMatchObject({ is_standard: 1, mitreisenden_typ: 'pauschal', transport_id: 'w1' })
    expect(alle("SELECT 1 FROM ausruestungsgegenstaende_standard_mitreisende WHERE gegenstand_id = 'e1'")).toEqual([])
  })

  it('fremde Gegenstände bleiben unberührt, fremde Verweise lehnen alles ab', async () => {
    raw.exec(`
      INSERT INTO hauptkategorien (id, titel, mandant_id) VALUES ('hB', 'Küche', '${B}');
      INSERT INTO kategorien (id, titel, hauptkategorie_id, mandant_id) VALUES ('kB', 'Gas', 'hB', '${B}');
      INSERT INTO transportmittel (id, name, zul_gesamtgewicht, eigengewicht, mandant_id) VALUES ('wB', 'Auto', 1500, 1000, '${B}');
      INSERT INTO tag_kategorien (id, titel, mandant_id) VALUES ('tkB', 'Saison', '${B}');
      INSERT INTO tags (id, titel, tag_kategorie_id, mandant_id) VALUES ('tB', 'Sommer', 'tkB', '${B}');
      INSERT INTO mitreisende (id, name, mandant_id) VALUES ('mB', 'Fremd', '${B}');
    `)
    expect(await bulkUpdateEquipment(db, B, ['e1'], { kategorie_id: 'kB' })).toBe(0)
    const fremd: BulkEquipmentPatch[] = [
      { kategorie_id: 'kB' },
      { transport_id: 'wB' },
      { tags_add: ['t1', 'tB'] },
      { tags_remove: ['tB'] },
      { mitreisenden_typ: 'ausgewaehlte', standard_mitreisende: ['mB'] },
    ]
    for (const patch of fremd) {
      await expect(bulkUpdateEquipment(db, A, ['e1'], { is_standard: false, ...patch })).rejects.toThrow(BulkEquipmentError)
    }
    expect(zeile('e1')).toMatchObject({ kategorie_id: 'k1', transport_id: 'w1', is_standard: 1 })
  })

  it('Offline-Anzeige entspricht dem Ergebnis des Servers', async () => {
    const patches: BulkEquipmentPatch[] = [
      { kategorie_id: 'k2', transport_id: 'w1' },
      { is_standard: true, erst_abreisetag_gepackt: true, mitreisenden_typ: 'alle' },
      { mitreisenden_typ: 'ausgewaehlte', standard_mitreisende: ['m2'], tags_add: ['t2'], tags_remove: ['t1'] },
      { status: 'Immer gepackt', is_standard: false },
      { status: 'Fest Installiert', transport_id: 'w1', tags_add: ['t2'], is_standard: false },
      { status: 'Ausgemustert', erst_abreisetag_gepackt: true, mitreisenden_typ: 'pauschal' },
      { status: 'Normal' },
    ]
    const stammdaten = {
      categories: [{ id: 'k2', titel: 'Kochen', hauptkategorie_titel: 'Küche' }],
      transportVehicles: [{ id: 'w1', name: 'Wohnwagen' }],
      tags: (alle('SELECT * FROM tags') as unknown as Tag[]),
      heute: todayInAppTimezone(),
    }
    const kern = (i: EquipmentItem) => ({ ...i, tags: (i.tags ?? []).map((t) => t.id).sort() })
    const ids = ['e1', 'e2', 'alt', 'fest']
    for (const patch of patches) {
      const erwartet = new Map((await itemsMitTags()).map((i) => [i.id, kern(applyBulkEquipmentPatch(i, patch, stammdaten))]))
      await bulkUpdateEquipment(db, A, ids, patch)
      for (const item of await itemsMitTags()) expect(kern(item), JSON.stringify(patch)).toEqual(erwartet.get(item.id))
    }
  })
})

describe('Mehrere Gegenstände löschen und wiederherstellen', () => {
  const TABELLEN = [...GESICHERTE_TABELLEN.map((t) => t.tabelle), ...GELEERTE_VERWEISE]
  const stand = () =>
    Object.fromEntries(TABELLEN.map((t) => [t, alle(`SELECT * FROM ${t} ORDER BY 1, 2`).map((r) => ({ ...r, updated_at: '' }))]))

  it('löscht samt Packlisten-Einträgen und stellt alles wieder her', async () => {
    const vorher = stand()
    expect(await bulkDeleteEquipment(db, A, ['e1', 'e2', 'gibt-es-nicht'], 'x1')).toEqual({ geloescht: 2, urlaubIds: ['u-neu'] })
    expect(alle('SELECT id FROM ausruestungsgegenstaende ORDER BY id')).toEqual([{ id: 'alt' }, { id: 'fest' }])
    expect(alle('SELECT * FROM packlisten_eintraege')).toEqual([])
    expect(alle("SELECT equipment_id FROM faelligkeiten WHERE id = 'f1'")).toEqual([{ equipment_id: null }])
    // Wiederholung aus der Offline-Queue ändert nichts, die Sicherung bleibt
    expect(await bulkDeleteEquipment(db, A, ['e1', 'e2'], 'x1')).toEqual({ geloescht: 0, urlaubIds: [] })

    expect(await bulkRestoreEquipment(db, A, 'x1')).toEqual({ wiederhergestellt: 2, urlaubIds: ['u-neu'] })
    expect(stand()).toEqual(vorher)
    expect(alle('SELECT * FROM ausruestung_loeschungen')).toEqual([])
    expect(await bulkRestoreEquipment(db, A, 'x1')).toEqual({ wiederhergestellt: 0, urlaubIds: [] })
  })

  it('stellt trotz inzwischen gelöschter Verweise wieder her', async () => {
    await bulkDeleteEquipment(db, A, ['e1', 'e2'], 'x1')
    raw.exec(`DELETE FROM packlisten WHERE id = 'p-neu'; DELETE FROM tags WHERE id = 't1'; DELETE FROM transportmittel WHERE id = 'w1'`)
    expect((await bulkRestoreEquipment(db, A, 'x1')).wiederhergestellt).toBe(2)
    expect(zeile('e1').transport_id).toBeNull()
    expect(tagsVon('e1')).toEqual([])
    expect(alle('SELECT id FROM packlisten_eintraege')).toEqual([{ id: 'pe-alt' }])
  })

  it('andere Teams können weder löschen noch wiederherstellen', async () => {
    expect((await bulkDeleteEquipment(db, B, ['e1'], 'x1')).geloescht).toBe(0)
    await bulkDeleteEquipment(db, A, ['e1'], 'x2')
    expect((await bulkRestoreEquipment(db, B, 'x2')).wiederhergestellt).toBe(0)
    expect((await bulkRestoreEquipment(db, A, 'x2')).wiederhergestellt).toBe(1)
  })

  it('räumt Sicherungen nach 7 Tagen ab', async () => {
    await bulkDeleteEquipment(db, A, ['e1'], 'alt')
    raw.exec("UPDATE ausruestung_loeschungen SET created_at = datetime('now', '-8 days')")
    await bulkDeleteEquipment(db, A, ['e2'], 'neu')
    expect(alle('SELECT DISTINCT loeschung_id AS l FROM ausruestung_loeschungen')).toEqual([{ l: 'neu' }])
  })

  /** Neue Spalte oder neue abhängige Tabelle → in GESICHERTE_TABELLEN bzw. GELEERTE_VERWEISE aufnehmen */
  it('sichert alle Spalten und alle abhängigen Tabellen des Schemas', () => {
    for (const t of GESICHERTE_TABELLEN) {
      const spalten = (alle(`PRAGMA table_info('${t.tabelle}')`) as { name: string }[]).map((c) => c.name)
      expect([...t.spalten, 'mandant_id'].sort(), t.tabelle).toEqual(spalten.sort())
    }
    const abhaengig = (alle("SELECT name FROM sqlite_master WHERE type = 'table'") as { name: string }[])
      .map((t) => t.name)
      .filter((name) =>
        (alle(`PRAGMA foreign_key_list('${name}')`) as { table: string }[]).some((fk) =>
          ['ausruestungsgegenstaende', 'packlisten_eintraege'].includes(fk.table)
        )
      )
    expect(abhaengig.filter((t) => !TABELLEN.includes(t))).toEqual([])
  })
})

describe('Hilfen für den Dialog', () => {
  it('teilt große Auswahlen auf', () => {
    expect(inTeile([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]])
    expect(inTeile([])).toEqual([])
  })

  it('gemeinsame Werte, gesperrte Gegenstände und fehlende Transportmittel', async () => {
    const items = await itemsMitTags()
    expect(bulkEquipmentVorgaben(items)).toMatchObject({ kategorie_id: 'k1', status: undefined, transport_id: undefined })
    expect(anzahlMitGesperrtenFeldern(items)).toBe(2)
    expect(festInstalliertOhneTransport(items, {})).toBe(0)
    expect(festInstalliertOhneTransport(items, { transport_id: null })).toBe(1)
    expect(festInstalliertOhneTransport(items, { status: 'Fest Installiert' })).toBe(2)
  })
})
