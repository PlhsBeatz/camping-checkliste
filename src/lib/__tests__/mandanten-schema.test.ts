import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { beforeAll, describe, expect, it } from 'vitest'
import { BESTAND_MANDANT_ID } from '@/lib/mandanten/bestand'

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

const root = process.cwd()
let db: DatabaseSync

function alle<T>(sql: string): T[] {
  return db.prepare(sql).all() as T[]
}

beforeAll(() => {
  db = new DatabaseSync(':memory:')
  db.exec(readFileSync(join(root, 'e2e/fixtures/schema.sql'), 'utf8'))
  const angewendet = new Set(
    [...readFileSync(join(root, 'e2e/fixtures/migrations-applied.sql'), 'utf8').matchAll(/'([^']+\.sql)'/g)].map(
      (m) => m[1]
    )
  )
  const neuere = readdirSync(join(root, 'migrations'))
    .filter((f) => f.endsWith('.sql') && !angewendet.has(f))
    .sort()
  for (const f of neuere) db.exec(readFileSync(join(root, 'migrations', f), 'utf8'))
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

  it('hält Mitgliedschaften bis #402 mit users deckungsgleich', () => {
    db.exec(`
      INSERT INTO mitreisenden_gruppe (id, name) VALUES ('g-test', 'Familie');
      INSERT INTO mitreisende (id, name, gruppe_id) VALUES ('m-test', 'Test', 'g-test');
      INSERT INTO users (id, email, password_hash, role, mitreisender_id)
        VALUES ('u-test', 'test@example.test', 'x', 'standard', 'm-test');
    `)
    const mitglied = () =>
      alle<{ mandant_id: string; rolle: string; mitreisender_id: string | null }>(
        "SELECT mandant_id, rolle, mitreisender_id FROM mandant_mitglieder WHERE user_id = 'u-test'"
      )
    expect(mitglied()).toEqual([{ mandant_id: BESTAND_MANDANT_ID, rolle: 'member', mitreisender_id: 'm-test' }])

    db.exec("UPDATE users SET role = 'system_admin' WHERE id = 'u-test'")
    expect(mitglied()[0]?.rolle).toBe('owner')

    db.exec("UPDATE users SET mitreisender_id = NULL WHERE id = 'u-test'")
    expect(mitglied()[0]?.mitreisender_id).toBeNull()

    db.exec("DELETE FROM users WHERE id = 'u-test'")
    expect(mitglied()).toEqual([])
  })
})
