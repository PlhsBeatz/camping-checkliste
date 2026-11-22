#!/usr/bin/env node
/**
 * Setzt die lokale E2E-D1 (Wrangler-Umgebung `e2e`, eigene database_id) vor dem Server-Start zurück.
 * Die Dev-DB (`camping-db`) wird nicht angefasst.
 *
 * Die Migrationskette in `migrations/` baut keine leere DB auf (doppelte 0002, unnummerierte
 * add_tags_system.sql – siehe docs/staging.md). Deshalb: Schema-Snapshot + Liste der darin
 * enthaltenen Migrationen einspielen, danach nur neuere Migrationen per `migrations apply`.
 *
 * Snapshot erneuern (z. B. wenn er sehr alt wird), aus einer lokalen DB ohne offene Migrationen:
 *   pnpm exec wrangler d1 export camping-db --local --no-data --output e2e/fixtures/schema.sql
 *   pnpm exec wrangler d1 export camping-db --local --table d1_migrations --no-schema --output e2e/fixtures/migrations-applied.sql
 */
import { execFileSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const wrangler = join(root, 'node_modules', 'wrangler', 'bin', 'wrangler.js')
const DB = 'camping-db-e2e'

function wranglerD1(args, { json = false } = {}) {
  const out = execFileSync(
    process.execPath,
    [wrangler, 'd1', ...args, '--local', '--env', 'e2e', ...(json ? ['--json'] : [])],
    {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'inherit'],
      env: { ...process.env, CI: 'true', WRANGLER_SEND_METRICS: 'false' },
    }
  )
  return json ? JSON.parse(out) : out
}

// 1. Alles in der E2E-DB löschen: erst Trigger/Views, dann Tabellen in umgekehrter Anlagereihenfolge
//    (D1 ignoriert `PRAGMA foreign_keys = OFF`; Kind-Tabellen entstehen nach ihren Eltern).
const [result] = wranglerD1(
  [
    'execute',
    DB,
    '--command',
    "SELECT type, name FROM sqlite_master WHERE type IN ('table', 'trigger', 'view') AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' ORDER BY rowid",
  ],
  { json: true }
)
const objects = result?.results ?? []
const tables = objects.filter((o) => o.type === 'table').map((o) => o.name)
if (objects.length > 0) {
  const drops = [
    'PRAGMA defer_foreign_keys = TRUE',
    ...objects.filter((o) => o.type === 'trigger').map((o) => `DROP TRIGGER IF EXISTS "${o.name}"`),
    ...objects.filter((o) => o.type === 'view').map((o) => `DROP VIEW IF EXISTS "${o.name}"`),
    ...[...tables].reverse().map((t) => `DROP TABLE IF EXISTS "${t}"`),
  ].join('; ')
  wranglerD1(['execute', DB, '--command', drops])
}

// 2. Schema + Migrationsstand einspielen, danach neuere Migrationen
wranglerD1(['execute', DB, '--file', 'e2e/fixtures/schema.sql'])
wranglerD1(['execute', DB, '--file', 'e2e/fixtures/migrations-applied.sql'])
wranglerD1(['migrations', 'apply', DB])
console.log(`[e2e] ${DB} zurückgesetzt (${tables.length} Tabellen entfernt)`)
