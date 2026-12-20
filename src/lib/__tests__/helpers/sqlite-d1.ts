import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import type { D1Database } from "@cloudflare/workers-types";

const BASISSCHEMA = "migrations/baseline/2.0.0.sql";

/** Dateinamen in `d1_migrations`-Einträgen einer SQL-Datei */
function eingetrageneMigrationen(sql: string): Set<string> {
  return new Set(
    [...sql.matchAll(/'([^']+\.sql)'/g)].map((m) => m[1] as string),
  );
}

/**
 * Schema wie in den E2E-Tests in einer SQLite-DB im Speicher: Basisschema (#356) + neuere Migrationen.
 *
 * `bis`: Migrationen ab dieser Datei weglassen (zum Testen einer Migration mit Altdaten). Liegt sie im
 * Basisschema, baut der Helfer den Stand vor 2.0.0 aus dem alten Snapshot (`fixtures/*-vor-2.0.0.sql`)
 * und der Kette auf – entfällt, sobald die Migrationen bis 2.0.0 archiviert sind.
 */
export function schemaDb(opts?: { bis?: string }): DatabaseSync {
  const root = process.cwd();
  const db = new DatabaseSync(":memory:");
  const basis = readFileSync(join(root, BASISSCHEMA), "utf8");
  let angewendet = eingetrageneMigrationen(basis);
  if (opts?.bis && angewendet.has(opts.bis)) {
    const fixtures = join(root, "src/lib/__tests__/fixtures");
    db.exec(readFileSync(join(fixtures, "schema-vor-2.0.0.sql"), "utf8"));
    angewendet = eingetrageneMigrationen(
      readFileSync(join(fixtures, "migrations-vor-2.0.0.sql"), "utf8"),
    );
  } else {
    db.exec(basis);
  }
  const neuere = readdirSync(join(root, "migrations"))
    .filter((f) => f.endsWith(".sql") && !angewendet.has(f))
    .sort()
    .filter((f) => !opts?.bis || f < opts.bis);
  for (const f of neuere)
    db.exec(readFileSync(join(root, "migrations", f), "utf8"));
  return db;
}

/** Schlanker D1-Ersatz über node:sqlite – genug für prepare/bind/first/all/run/batch */
export function asD1(db: DatabaseSync): D1Database {
  const statement = (sql: string, args: SQLInputValue[] = []) => ({
    sql,
    bind: (...next: unknown[]) => statement(sql, next as SQLInputValue[]),
    first: async () => (db.prepare(sql).get(...args) as unknown) ?? null,
    all: async () => ({
      results: db.prepare(sql).all(...args) as unknown[],
      success: true,
      meta: {},
    }),
    run: async () => {
      const r = db.prepare(sql).run(...args);
      return { success: true, meta: { changes: Number(r.changes) } };
    },
  });
  return {
    prepare: (sql: string) => statement(sql),
    batch: async (
      stmts: Array<{
        sql: string;
        run: () => Promise<unknown>;
        all: () => Promise<unknown>;
      }>,
    ) => {
      db.exec("BEGIN");
      try {
        const out = [];
        // Wie D1: SELECT/PRAGMA liefern im Batch ihre Zeilen, alles andere das run()-Ergebnis
        for (const s of stmts)
          out.push(
            await (/^\s*(select|pragma)\b/i.test(s.sql) ? s.all() : s.run()),
          );
        db.exec("COMMIT");
        return out;
      } catch (e) {
        db.exec("ROLLBACK");
        throw e;
      }
    },
  } as unknown as D1Database;
}
