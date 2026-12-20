import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { schemaDb } from "./helpers/sqlite-d1";

/**
 * Wächter für `migrations/` (#248): Wrangler wendet Dateien in Namensreihenfolge an und merkt sich
 * nur den Dateinamen. Doppelte Nummern oder unnummerierte Dateien fallen deshalb erst auf, wenn eine
 * Umgebung sie in falscher Reihenfolge anwendet – so ist es mit `0080_packliste_share_links.sql`
 * (Staging/Dev, nie gemergt) passiert.
 */
const MIGRATIONS_DIR = join(process.cwd(), "migrations");

/** Historische Doppelungen – bereits überall angewendet, Dateinamen dürfen sich nicht ändern. */
const LEGACY_DUPLICATES: Record<string, string[]> = {
  "0002": [
    "0002_transport_mitreisenden.sql",
    "0002_transport_mitreisenden_v2.sql",
  ],
  "0026": [
    "0026_mitreisende_spalten.sql",
    "0026_mitreisenden_gruppen_rollen.sql",
    "0026_users_einladungen_rollen.sql",
  ],
};

const sqlFiles = readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith(".sql"));

describe("migrations/", () => {
  it("enthält nur nummerierte Dateien im Format NNNN_name.sql", () => {
    const invalid = sqlFiles.filter((f) => !/^\d{4}_[a-z0-9_]+\.sql$/.test(f));
    expect(invalid).toEqual([]);
  });

  it("vergibt jede Nummer nur einmal (außer den bekannten Altlasten)", () => {
    const byNumber = new Map<string, string[]>();
    for (const f of sqlFiles) {
      const nr = f.slice(0, 4);
      byNumber.set(nr, [...(byNumber.get(nr) ?? []), f]);
    }
    const duplicates = [...byNumber.entries()]
      .filter(([, files]) => files.length > 1)
      .filter(
        ([nr, files]) =>
          JSON.stringify(files.sort()) !==
          JSON.stringify(LEGACY_DUPLICATES[nr]),
      );
    expect(duplicates).toEqual([]);
  });

  it("hat keine Lücken in der Nummerierung", () => {
    const numbers = [
      ...new Set(sqlFiles.map((f) => Number(f.slice(0, 4)))),
    ].sort((a, b) => a - b);
    const missing = numbers.flatMap((n, i) => {
      const prev = numbers[i - 1];
      return prev !== undefined && n !== prev + 1 ? [n - 1] : [];
    });
    expect(missing).toEqual([]);
  });
});

/** Basisschema 2.0.0 (#356): neue Datenbanken starten dort, nicht bei 0001. */
describe("migrations/baseline/2.0.0.sql", () => {
  const basis = readFileSync(
    join(MIGRATIONS_DIR, "baseline", "2.0.0.sql"),
    "utf8",
  );
  const eingetragen = [...basis.matchAll(/^\s+\('([^']+\.sql)'\)/gm)].map(
    (m) => m[1] as string,
  );

  it("führt nur vorhandene Migrationen als angewendet, lückenlos bis zur letzten enthaltenen", () => {
    const letzte = [...eingetragen].sort().at(-1) as string;
    expect(eingetragen.length).toBeGreaterThan(0);
    expect(eingetragen.filter((f) => !sqlFiles.includes(f))).toEqual([]);
    expect(
      sqlFiles.filter((f) => f <= letzte && !eingetragen.includes(f)),
    ).toEqual([]);
  });

  it("ergibt dasselbe Schema wie der Stand vor 2.0.0 mit der ganzen Kette", () => {
    const fixtures = join(process.cwd(), "src/lib/__tests__/fixtures");
    const alt = new DatabaseSync(":memory:");
    alt.exec(readFileSync(join(fixtures, "schema-vor-2.0.0.sql"), "utf8"));
    const vorher = new Set(
      [
        ...readFileSync(
          join(fixtures, "migrations-vor-2.0.0.sql"),
          "utf8",
        ).matchAll(/'([^']+\.sql)'/g),
      ].map((m) => m[1]),
    );
    for (const f of [...sqlFiles].sort().filter((f) => !vorher.has(f))) {
      alt.exec(readFileSync(join(MIGRATIONS_DIR, f), "utf8"));
    }
    // Spaltenreihenfolge zählt nicht (Basisschema folgt der Produktion, der alte Snapshot weicht in drei Tabellen ab)
    const neu = schemaDb();
    expect(schemaStruktur(neu)).toEqual(schemaStruktur(alt));
    expect(startdaten(neu)).toEqual(startdaten(alt));
  });
});

/** Zeilen aller Tabellen außer d1_migrations (Startdaten der Migrationen, ohne Zeitstempel) */
function startdaten(db: DatabaseSync) {
  const tabellen = db
    .prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name <> 'd1_migrations' ORDER BY name",
    )
    .all() as Array<{ name: string }>;
  return tabellen
    .flatMap(({ name }) =>
      (
        db.prepare(`SELECT * FROM "${name}"`).all() as Array<
          Record<string, unknown>
        >
      ).map((zeile) =>
        JSON.stringify([
          name,
          Object.entries(zeile)
            .filter(([k]) => !/_at$/.test(k))
            .map(([k, v]) => [k, /_am$/.test(k) ? v !== null : v])
            .sort(),
        ]),
      ),
    )
    .sort();
}

function schemaStruktur(db: DatabaseSync) {
  const alle = <T>(sql: string) => db.prepare(sql).all() as T[];
  const norm = (sql: string | null) =>
    (sql ?? "")
      .replace(/\s+/g, " ")
      .replace(/if not exists /i, "")
      .trim()
      .toLowerCase();
  const tabellen = alle<{ name: string }>(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
  ).map(({ name }) => ({
    name,
    spalten: alle<Record<string, unknown>>(`PRAGMA table_info("${name}")`)
      .map((c) => [
        c.name,
        String(c.type).toUpperCase(),
        c.notnull,
        c.dflt_value,
        c.pk,
      ])
      .sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
    fremdschluessel: alle<Record<string, unknown>>(
      `PRAGMA foreign_key_list("${name}")`,
    )
      .map((f) => [f.table, f.from, f.to, f.on_update, f.on_delete])
      .map((f) => JSON.stringify(f))
      .sort(),
  }));
  const objekte = alle<{ type: string; name: string; sql: string | null }>(
    "SELECT type, name, sql FROM sqlite_master WHERE type IN ('index', 'trigger') AND name NOT LIKE 'sqlite_%' ORDER BY name",
  ).map((o) => [o.type, o.name, norm(o.sql)]);
  return { tabellen, objekte };
}
