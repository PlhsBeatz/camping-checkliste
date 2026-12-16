import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { schemaDb } from './helpers/sqlite-d1'

const MIGRATION = '0089_vorschlaege_packmuster_je_team.sql'

/** Smart-Vorschläge und Packmuster je Team (#403): Daten bleiben, Schlüssel je Team */
describe(`Migration ${MIGRATION}`, () => {
  function migrieren() {
    const db = schemaDb({ bis: MIGRATION })
    db.exec(`
      INSERT INTO smart_vorschlaege (id, kind, status, titel, payload_json, fingerprint)
        VALUES ('s1', 'xor_candidate', 'pending', 'Entweder A oder B', '{}', 'xor:a|b');
      INSERT INTO packing_pattern_snapshot (id, payload_json, computed_at)
        VALUES ('current', '{"frequent_adds":[]}', '2026-12-01 03:00:00');
      INSERT INTO mandanten (id, name) VALUES ('team-b', 'B');
    `)
    db.exec('BEGIN')
    db.exec(readFileSync(join(process.cwd(), 'migrations', MIGRATION), 'utf8'))
    db.exec('COMMIT')
    return db
  }

  it('behält Vorschläge und Packmuster im Bestands-Team', () => {
    const db = migrieren()
    expect(db.prepare('SELECT id, mandant_id, fingerprint FROM smart_vorschlaege').all()).toEqual([
      { id: 's1', mandant_id: 'mandant_bestand', fingerprint: 'xor:a|b' },
    ])
    expect(db.prepare('SELECT * FROM packing_pattern_snapshot').all()).toEqual([
      {
        mandant_id: 'mandant_bestand',
        id: 'current',
        payload_json: '{"frequent_adds":[]}',
        computed_at: '2026-12-01 03:00:00',
      },
    ])
  })

  it('derselbe Fingerprint und dasselbe Packmuster sind je Team möglich, im Team weiter eindeutig', () => {
    const db = migrieren()
    db.exec(`
      INSERT INTO smart_vorschlaege (id, kind, status, titel, payload_json, fingerprint, mandant_id)
        VALUES ('s2', 'xor_candidate', 'pending', 'Entweder A oder B', '{}', 'xor:a|b', 'team-b');
      INSERT INTO packing_pattern_snapshot (mandant_id, id, payload_json) VALUES ('team-b', 'current', '{}');
    `)
    expect(() =>
      db.exec(`INSERT INTO smart_vorschlaege (id, kind, status, titel, payload_json, fingerprint, mandant_id)
               VALUES ('s3', 'xor_candidate', 'pending', 'x', '{}', 'xor:a|b', 'team-b')`)
    ).toThrow(/UNIQUE/)
    expect(() =>
      db.exec(`INSERT INTO packing_pattern_snapshot (mandant_id, id, payload_json) VALUES ('team-b', 'current', '{}')`)
    ).toThrow(/UNIQUE|PRIMARY/)
  })
})
