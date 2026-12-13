import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { schemaDb } from './helpers/sqlite-d1'

const MIGRATION = '0085_verbrauch_medien_je_team.sql'

/** Neuaufbau von verbrauch_medien (#403): Daten und Zuordnungen bleiben, Schlüssel je Team */
describe(`Migration ${MIGRATION}`, () => {
  function vorher() {
    const db = schemaDb({ bis: MIGRATION })
    db.exec(`PRAGMA foreign_keys = ON`)
    db.exec(`
      INSERT INTO hauptkategorien (id, titel) VALUES ('h1', 'Küche');
      INSERT INTO kategorien (id, titel, hauptkategorie_id) VALUES ('k1', 'Gas', 'h1');
      INSERT INTO ausruestungsgegenstaende (id, was, kategorie_id) VALUES ('e1', 'Gasflasche', 'k1');
      INSERT INTO verbrauch_medien (id, schluessel, name, sort_order) VALUES ('gas', 'gas', 'Gas', 10);
      INSERT INTO verbrauch_medien_ausruestung (medium_id, equipment_id) VALUES ('gas', 'e1');
      INSERT INTO verbrauch_messungen (id, typ, wert_start) VALUES ('m1', 'gas', 11);
    `)
    return db
  }

  it('behält Medien, Zuordnungen und Messungen', () => {
    const db = vorher()
    db.exec(readFileSync(join(process.cwd(), 'migrations', MIGRATION), 'utf8'))
    expect(db.prepare(`SELECT id, mandant_id, schluessel, name, sort_order FROM verbrauch_medien`).all()).toEqual([
      { id: 'gas', mandant_id: 'mandant_bestand', schluessel: 'gas', name: 'Gas', sort_order: 10 },
    ])
    expect(db.prepare(`SELECT medium_id, equipment_id, mandant_id FROM verbrauch_medien_ausruestung`).all()).toEqual([
      { medium_id: 'gas', equipment_id: 'e1', mandant_id: 'mandant_bestand' },
    ])
    expect(db.prepare(`SELECT COUNT(*) AS n FROM verbrauch_messungen`).get()).toEqual({ n: 1 })
    expect(
      db.prepare(`SELECT name FROM sqlite_master WHERE name = 'verbrauch_medien_ausruestung_sicherung'`).get()
    ).toBeUndefined()
    expect(db.prepare(`PRAGMA foreign_key_check`).all()).toEqual([])
  })

  it('erlaubt denselben Schlüssel in zwei Teams, nicht doppelt im selben', () => {
    const db = vorher()
    db.exec(readFileSync(join(process.cwd(), 'migrations', MIGRATION), 'utf8'))
    db.exec(`INSERT INTO mandanten (id, name) VALUES ('team-b', 'B')`)
    db.exec(`INSERT INTO verbrauch_medien (id, mandant_id, schluessel, name) VALUES ('x', 'team-b', 'gas', 'Gas')`)
    expect(() =>
      db.exec(`INSERT INTO verbrauch_medien (id, mandant_id, schluessel, name) VALUES ('y', 'team-b', 'gas', 'Gas')`)
    ).toThrow(/UNIQUE/)
    // Löschen eines Mediums räumt seine Zuordnungen weiter per CASCADE ab
    db.exec(`DELETE FROM verbrauch_medien WHERE id = 'gas'`)
    expect(db.prepare(`SELECT COUNT(*) AS n FROM verbrauch_medien_ausruestung`).get()).toEqual({ n: 0 })
  })
})
