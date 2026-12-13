import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import type { D1Database } from '@cloudflare/workers-types'

/**
 * Schema wie in den E2E-Tests (Snapshot + neuere Migrationen) in einer SQLite-DB im Speicher.
 */
export function schemaDb(opts?: { bis?: string }): DatabaseSync {
  const root = process.cwd()
  const db = new DatabaseSync(':memory:')
  db.exec(readFileSync(join(root, 'e2e/fixtures/schema.sql'), 'utf8'))
  const angewendet = new Set(
    [...readFileSync(join(root, 'e2e/fixtures/migrations-applied.sql'), 'utf8').matchAll(/'([^']+\.sql)'/g)].map(
      (m) => m[1]
    )
  )
  const neuere = readdirSync(join(root, 'migrations'))
    .filter((f) => f.endsWith('.sql') && !angewendet.has(f))
    .sort()
    // `bis`: Migrationen ab dieser Datei weglassen (zum Testen einer Migration mit Altdaten)
    .filter((f) => !opts?.bis || f < opts.bis)
  for (const f of neuere) db.exec(readFileSync(join(root, 'migrations', f), 'utf8'))
  return db
}

/** Schlanker D1-Ersatz über node:sqlite – genug für prepare/bind/first/all/run/batch */
export function asD1(db: DatabaseSync): D1Database {
  const statement = (sql: string, args: SQLInputValue[] = []) => ({
    sql,
    bind: (...next: unknown[]) => statement(sql, next as SQLInputValue[]),
    first: async () => (db.prepare(sql).get(...args) as unknown) ?? null,
    all: async () => ({ results: db.prepare(sql).all(...args) as unknown[], success: true, meta: {} }),
    run: async () => {
      const r = db.prepare(sql).run(...args)
      return { success: true, meta: { changes: Number(r.changes) } }
    },
  })
  return {
    prepare: (sql: string) => statement(sql),
    batch: async (stmts: Array<{ sql: string; run: () => Promise<unknown>; all: () => Promise<unknown> }>) => {
      db.exec('BEGIN')
      try {
        const out = []
        // Wie D1: SELECT/PRAGMA liefern im Batch ihre Zeilen, alles andere das run()-Ergebnis
        for (const s of stmts) out.push(await (/^\s*(select|pragma)\b/i.test(s.sql) ? s.all() : s.run()))
        db.exec('COMMIT')
        return out
      } catch (e) {
        db.exec('ROLLBACK')
        throw e
      }
    },
  } as unknown as D1Database
}
