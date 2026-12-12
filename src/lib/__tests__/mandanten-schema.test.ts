import type { DatabaseSync } from 'node:sqlite'
import { beforeAll, describe, expect, it } from 'vitest'
import { BESTAND_MANDANT_ID } from '@/lib/mandanten/bestand'
import { schemaDb } from './helpers/sqlite-d1'

/**
 * Wächter für die Mandantentrennung im Schema (#401): Jede fachliche Tabelle trägt `mandant_id`.
 * Baut das Schema wie die E2E-Tests auf (Snapshot + neuere Migrationen) in einer SQLite-DB im Speicher.
 * Neue Tabelle ohne `mandant_id` → hier eintragen, wenn sie bewusst global ist, sonst Spalte ergänzen.
 */
const GLOBALE_TABELLEN = new Set([
  'd1_migrations',
  'mandanten',
  // je Benutzer
  'users',
  'push_subscriptions',
  'login_attempts',
  'feedback_submissions',
  // plattformweite Kataloge und Caches ohne personenbezogene Inhalte
  'wohnwagen_katalog',
  'ai_call_cache',
  'campingplatz_routen_cache',
  'campingplatz_segment_routen_cache',
])

let db: DatabaseSync

function alle<T>(sql: string): T[] {
  return db.prepare(sql).all() as T[]
}

beforeAll(() => {
  db = schemaDb()
})

describe('Schema: Mandantentrennung (#401)', () => {
  it('jede fachliche Tabelle hat mandant_id', () => {
    const tabellen = alle<{ name: string }>(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'"
    ).map((t) => t.name)
    const ohne = tabellen.filter(
      (t) =>
        !GLOBALE_TABELLEN.has(t) &&
        !alle<{ name: string }>(`PRAGMA table_info('${t}')`).some((c) => c.name === 'mandant_id')
    )
    expect(ohne).toEqual([])
  })

  it('legt das Bestands-Team an', () => {
    expect(alle<{ id: string }>('SELECT id FROM mandanten')).toEqual([{ id: BESTAND_MANDANT_ID }])
  })

  it('ordnet Zeilen des heutigen Codes (ohne mandant_id) dem Bestands-Team zu', () => {
    db.exec("INSERT INTO tag_kategorien (id, titel) VALUES ('tk-test', 'Test')")
    expect(alle<{ mandant_id: string }>("SELECT mandant_id FROM tag_kategorien WHERE id = 'tk-test'")).toEqual([
      { mandant_id: BESTAND_MANDANT_ID },
    ])
  })

  it('Mitgliedschaften pflegt seit #402 der Code – keine Sync-Trigger mehr auf users', () => {
    expect(alle<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'trigger' AND name LIKE 'mandant_%'")).toEqual(
      []
    )
  })

  it('löscht Mitgliedschaften mit dem Benutzer', () => {
    db.exec(`
      INSERT INTO users (id, email, password_hash, role) VALUES ('u-test', 'test@example.test', 'x', 'standard');
      INSERT INTO mandant_mitglieder (user_id, mandant_id, rolle) VALUES ('u-test', 'mandant_bestand', 'member');
      DELETE FROM users WHERE id = 'u-test';
    `)
    expect(alle("SELECT * FROM mandant_mitglieder WHERE user_id = 'u-test'")).toEqual([])
  })
})
