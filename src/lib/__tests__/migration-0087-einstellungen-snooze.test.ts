import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { schemaDb } from './helpers/sqlite-d1'

const MIGRATION = '0087_einstellungen_snooze_je_team.sql'

/** Neuaufbau von app_einstellungen und attention_snooze (#403): Daten bleiben, Schlüssel je Team */
describe(`Migration ${MIGRATION}`, () => {
  function migrieren() {
    const db = schemaDb({ bis: MIGRATION })
    db.exec(`
      INSERT INTO app_einstellungen (schluessel, wert, updated_at)
        VALUES ('buchungsmail.erlaubte_absender', '["@platz.de"]', '2026-01-01 10:00:00');
      INSERT INTO attention_snooze (item_key, snoozed_until, created_at)
        VALUES ('wartung:f1', '2027-01-10', '2026-12-01 09:00:00');
    `)
    // Wie D1: die ganze Migration in einer Transaktion
    db.exec('BEGIN')
    db.exec(readFileSync(join(process.cwd(), 'migrations', MIGRATION), 'utf8'))
    db.exec('COMMIT')
    return db
  }

  it('behält Einstellungen und zurückgestellte Hinweise samt Zeitstempeln im Bestands-Team', () => {
    const db = migrieren()
    expect(db.prepare('SELECT * FROM app_einstellungen').all()).toEqual([
      {
        mandant_id: 'mandant_bestand',
        schluessel: 'buchungsmail.erlaubte_absender',
        wert: '["@platz.de"]',
        updated_at: '2026-01-01 10:00:00',
      },
    ])
    expect(db.prepare('SELECT * FROM attention_snooze').all()).toEqual([
      {
        mandant_id: 'mandant_bestand',
        item_key: 'wartung:f1',
        snoozed_until: '2027-01-10',
        created_at: '2026-12-01 09:00:00',
      },
    ])
  })

  it('erlaubt denselben Schlüssel in zwei Teams, aber nicht doppelt im selben Team', () => {
    const db = migrieren()
    db.exec(`
      INSERT INTO app_einstellungen (mandant_id, schluessel, wert)
        VALUES ('team-b', 'buchungsmail.erlaubte_absender', '[]');
      INSERT INTO attention_snooze (mandant_id, item_key, snoozed_until) VALUES ('team-b', 'wartung:f1', '2027-02-01');
    `)
    expect(db.prepare('SELECT COUNT(*) AS n FROM app_einstellungen').get()).toEqual({ n: 2 })
    expect(db.prepare('SELECT COUNT(*) AS n FROM attention_snooze').get()).toEqual({ n: 2 })
    expect(() =>
      db.exec(`INSERT INTO attention_snooze (item_key, snoozed_until) VALUES ('wartung:f1', '2027-03-01')`)
    ).toThrow(/UNIQUE/)
  })
})
