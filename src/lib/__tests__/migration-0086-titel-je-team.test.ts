import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { schemaDb } from './helpers/sqlite-d1'

const MIGRATION = '0086_kategorien_vorlagen_titel_je_team.sql'

/** Neuaufbau von hauptkategorien und packlisten_vorlagen (#403): Daten bleiben, Titel je Team */
describe(`Migration ${MIGRATION}`, () => {
  function vorher() {
    const db = schemaDb({ bis: MIGRATION })
    db.exec(`PRAGMA foreign_keys = ON`)
    db.exec(`
      INSERT INTO transportmittel (id, name, zul_gesamtgewicht, eigengewicht) VALUES ('t1', 'Wohnwagen', 1500, 1100);
      INSERT INTO hauptkategorien (id, titel, reihenfolge, pauschalgewicht, pauschal_transport_id, updated_at)
        VALUES ('h1', 'Küche', 3, 2.5, 't1', '2024-01-01 10:00:00');
      INSERT INTO kategorien (id, titel, hauptkategorie_id, updated_at) VALUES ('k1', 'Gas', 'h1', '2024-02-02 10:00:00');
      INSERT INTO hauptkategorien (id, titel) VALUES ('h9', 'Werkstatt');
      INSERT INTO kategorien (id, titel, hauptkategorie_id) VALUES ('k9', 'Gas', 'h9');
      INSERT INTO ausruestungsgegenstaende (id, was, kategorie_id) VALUES ('e1', 'Gasflasche', 'k1');
      INSERT INTO packlisten_vorlagen (id, titel, beschreibung) VALUES ('v1', 'Wochenende', 'kurz');
      INSERT INTO vorlagen_eintraege (vorlage_id, gegenstand_id, anzahl) VALUES ('v1', 'e1', 2);
    `)
    return db
  }

  /** Wie D1: die ganze Migration in einer Transaktion (aufgeschobene Fremdschlüssel bis zum COMMIT) */
  function migrieren() {
    const db = vorher()
    db.exec('BEGIN')
    db.exec(readFileSync(join(process.cwd(), 'migrations', MIGRATION), 'utf8'))
    db.exec('COMMIT')
    return db
  }

  it('behält Hauptkategorien, Kategorie-Verweise, Vorlagen und Einträge', () => {
    const db = migrieren()
    expect(
      db
        .prepare(
          `SELECT id, titel, reihenfolge, pauschalgewicht, pauschal_transport_id, mandant_id, updated_at
           FROM hauptkategorien WHERE id = 'h1'`
        )
        .all()
    ).toEqual([
      {
        id: 'h1',
        titel: 'Küche',
        reihenfolge: 3,
        pauschalgewicht: 2.5,
        pauschal_transport_id: 't1',
        mandant_id: 'mandant_bestand',
        updated_at: '2024-01-01 10:00:00',
      },
    ])
    // Verweis zurückgespielt, Zeitstempel unverändert
    // Gleicher Kategorie-Titel unter zwei Hauptkategorien übersteht den Umbau
    expect(db.prepare(`SELECT id, hauptkategorie_id FROM kategorien ORDER BY id`).all()).toEqual([
      { id: 'k1', hauptkategorie_id: 'h1' },
      { id: 'k9', hauptkategorie_id: 'h9' },
    ])
    expect(db.prepare(`SELECT updated_at FROM kategorien WHERE id = 'k1'`).get()).toEqual({
      updated_at: '2024-02-02 10:00:00',
    })
    expect(db.prepare(`SELECT id, titel, beschreibung, mandant_id FROM packlisten_vorlagen`).all()).toEqual([
      { id: 'v1', titel: 'Wochenende', beschreibung: 'kurz', mandant_id: 'mandant_bestand' },
    ])
    expect(db.prepare(`SELECT vorlage_id, gegenstand_id, anzahl FROM vorlagen_eintraege`).all()).toEqual([
      { vorlage_id: 'v1', gegenstand_id: 'e1', anzahl: 2 },
    ])
    expect(
      db.prepare(`SELECT name FROM sqlite_master WHERE name LIKE '%_sicherung'`).all()
    ).toEqual([])
    expect(db.prepare(`PRAGMA foreign_key_check`).all()).toEqual([])
    const trigger = db
      .prepare(`SELECT name FROM sqlite_master WHERE type = 'trigger' AND name IN (
        'update_hauptkategorien_timestamp', 'update_kategorien_timestamp', 'update_packlisten_vorlagen_timestamp'
      ) ORDER BY name`)
      .all()
    expect(trigger).toHaveLength(3)
  })

  it('erlaubt denselben Titel in zwei Teams, nicht doppelt im selben', () => {
    const db = migrieren()
    db.exec(`INSERT INTO mandanten (id, name) VALUES ('team-b', 'B')`)
    db.exec(`INSERT INTO hauptkategorien (id, titel, mandant_id) VALUES ('h2', 'Küche', 'team-b')`)
    expect(() =>
      db.exec(`INSERT INTO hauptkategorien (id, titel, mandant_id) VALUES ('h3', 'Küche', 'team-b')`)
    ).toThrow(/UNIQUE/)
    db.exec(`INSERT INTO packlisten_vorlagen (id, titel, mandant_id) VALUES ('v2', 'Wochenende', 'team-b')`)
    expect(() =>
      db.exec(`INSERT INTO packlisten_vorlagen (id, titel, mandant_id) VALUES ('v3', 'Wochenende', 'team-b')`)
    ).toThrow(/UNIQUE/)
  })

  it('Fremdschlüssel wirken weiter: RESTRICT bei Hauptkategorie, CASCADE bei Vorlage', () => {
    const db = migrieren()
    expect(() => db.exec(`DELETE FROM hauptkategorien WHERE id = 'h1'`)).toThrow(/FOREIGN KEY/)
    db.exec(`DELETE FROM packlisten_vorlagen WHERE id = 'v1'`)
    expect(db.prepare(`SELECT COUNT(*) AS n FROM vorlagen_eintraege`).get()).toEqual({ n: 0 })
  })
})
