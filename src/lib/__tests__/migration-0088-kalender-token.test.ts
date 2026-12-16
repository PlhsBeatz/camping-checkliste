import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { schemaDb } from './helpers/sqlite-d1'

const MIGRATION = '0088_kalender_token_je_team.sql'

/** Neuaufbau von integration_calendar_token (#403): bestehender Token bleibt, ein Token je Team */
describe(`Migration ${MIGRATION}`, () => {
  function migrieren() {
    const db = schemaDb({ bis: MIGRATION })
    db.exec(`
      INSERT INTO integration_tokens (id, name, token_hash, token_prefix, purpose)
        VALUES ('t1', 'Urlaubs-Kalender', 'hash', 'cpl_abc', 'calendar');
      INSERT INTO integration_calendar_token (id, token_id, token_value, updated_at)
        VALUES (1, 't1', 'cpl_abcdef', '2026-11-01 08:00:00');
      INSERT INTO integration_ical_cache (feed_key, body, updated_at) VALUES ('alle', 'BEGIN:VCALENDAR', '2026-11-02 08:00:00');
      INSERT INTO mandanten (id, name) VALUES ('team-c', 'C');
      INSERT INTO urlaube (id, titel, startdatum, enddatum, reiseziel_name, mandant_id)
        VALUES ('v-c', 'Herbst', '2027-10-01', '2027-10-05', 'Wald', 'team-c');
      INSERT INTO integration_vacation_state (vacation_id, percent) VALUES ('v-c', 40);
    `)
    db.exec('BEGIN')
    db.exec(readFileSync(join(process.cwd(), 'migrations', MIGRATION), 'utf8'))
    db.exec('COMMIT')
    return db
  }

  it('behält den Kalender-Token samt Zeitstempel im Bestands-Team', () => {
    const db = migrieren()
    expect(db.prepare('SELECT * FROM integration_calendar_token').all()).toEqual([
      { mandant_id: 'mandant_bestand', token_id: 't1', token_value: 'cpl_abcdef', updated_at: '2026-11-01 08:00:00' },
    ])
  })

  it('iCal-Cache bleibt erhalten und ist je Team getrennt; Pack-Zustand bekommt das Team des Urlaubs', () => {
    const db = migrieren()
    expect(db.prepare('SELECT * FROM integration_ical_cache').all()).toEqual([
      { mandant_id: 'mandant_bestand', feed_key: 'alle', body: 'BEGIN:VCALENDAR', updated_at: '2026-11-02 08:00:00' },
    ])
    db.exec(`INSERT INTO integration_ical_cache (mandant_id, feed_key, body) VALUES ('team-c', 'alle', 'X')`)
    expect(db.prepare('SELECT COUNT(*) AS n FROM integration_ical_cache').get()).toEqual({ n: 2 })
    expect(db.prepare('SELECT mandant_id AS m, percent FROM integration_vacation_state').all()).toEqual([
      { m: 'team-c', percent: 40 },
    ])
  })

  it('erlaubt einen Kalender-Token je Team, aber nur einen', () => {
    const db = migrieren()
    db.exec(`
      INSERT INTO mandanten (id, name) VALUES ('team-b', 'B');
      INSERT INTO integration_tokens (id, name, token_hash, token_prefix, purpose, mandant_id)
        VALUES ('t2', 'Urlaubs-Kalender', 'hash2', 'cpl_xyz', 'calendar', 'team-b');
      INSERT INTO integration_calendar_token (mandant_id, token_id, token_value) VALUES ('team-b', 't2', 'cpl_xyz1');
    `)
    expect(db.prepare('SELECT COUNT(*) AS n FROM integration_calendar_token').get()).toEqual({ n: 2 })
    expect(() =>
      db.exec(`INSERT INTO integration_calendar_token (mandant_id, token_id, token_value) VALUES ('team-b', 't2', 'x')`)
    ).toThrow(/UNIQUE|PRIMARY/)
  })
})
