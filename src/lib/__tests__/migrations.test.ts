import { readdirSync, readFileSync } from "node:fs";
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
/** Migrationen bis 2.0.0, nach dem Release archiviert – Dateinamen dürfen sich nie ändern */
const ARCHIV_DIR = join(process.cwd(), "docs", "archive", "migrations");

const sqlFiles = readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith(".sql"));

describe("migrations/", () => {
  it("enthält nur nummerierte Dateien im Format NNNN_name.sql", () => {
    const invalid = sqlFiles.filter((f) => !/^\d{4}_[a-z0-9_]+\.sql$/.test(f));
    expect(invalid).toEqual([]);
  });

  it("vergibt jede Nummer nur einmal", () => {
    const nummern = sqlFiles.map((f) => f.slice(0, 4));
    expect(nummern.filter((nr, i) => nummern.indexOf(nr) !== i)).toEqual([]);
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
  const archiv = readdirSync(ARCHIV_DIR).filter((f) =>
    /^\d{4}_.*\.sql$/.test(f),
  );
  const letzte = [...eingetragen].sort().at(-1) as string;

  it("führt genau die archivierten Migrationen als angewendet", () => {
    expect(eingetragen.length).toBeGreaterThan(0);
    expect([...eingetragen].sort()).toEqual([...archiv].sort());
  });

  it("neue Migrationen setzen die Nummerierung nach dem Basisschema fort", () => {
    const erste = [...sqlFiles].sort()[0];
    expect(sqlFiles.filter((f) => f <= letzte)).toEqual([]);
    if (erste)
      expect(Number(erste.slice(0, 4))).toBe(Number(letzte.slice(0, 4)) + 1);
  });

  it("baut ein Schema mit Startdaten auf (Team mandant_bestand mit Modulen)", () => {
    const db = schemaDb();
    const team = db
      .prepare(
        "SELECT COUNT(*) AS n FROM mandanten WHERE id = 'mandant_bestand'",
      )
      .get() as { n: number };
    const modulAnzahl = db
      .prepare(
        "SELECT COUNT(*) AS n FROM mandant_module WHERE mandant_id = 'mandant_bestand'",
      )
      .get() as { n: number };
    expect(team.n).toBe(1);
    expect(modulAnzahl.n).toBeGreaterThan(0);
  });
});
