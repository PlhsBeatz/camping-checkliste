import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { D1Database } from "@cloudflare/workers-types";
import { describe, expect, it, vi } from "vitest";
import { countOpenSmartSuggestions } from "@/lib/smart-suggestions";

// Heuristik ausblenden: Ein XOR-Kandidat zählt hier genau dann, wenn das aus `payload_json`
// gelesene Objekt `related: true` trägt – so prüft der Test, dass die Spalte wirklich gelesen wird.
vi.mock("@/lib/xor-relatedness", () => ({
  xorSuggestionContentRelated: (payload: Record<string, unknown>) =>
    payload.related === true,
}));

/**
 * `countOpenSmartSuggestions` liefert die Badge-Zahl offener Vorschläge (`GET /api/suggestions?count=1`).
 * Früher las die XOR-Abfrage die nicht existierende Spalte `payload` statt `payload_json` – D1 brach den
 * ganzen Batch mit „no such column“ ab, der catch lieferte 0. Der Mock unten verhält sich wie D1:
 * unbekannte Spalten in der SELECT-Liste werfen, die Spalten kommen aus der Migration.
 */
const SCHEMA_SQL = readFileSync(
  join(process.cwd(), "migrations", "0054_smart_features.sql"),
  "utf8",
);

function schemaColumns(): Set<string> {
  const m = SCHEMA_SQL.match(
    /CREATE TABLE IF NOT EXISTS smart_vorschlaege \(([\s\S]*?)\n\);/,
  );
  if (!m?.[1]) throw new Error("Schema von smart_vorschlaege nicht gefunden");
  return new Set(
    m[1]
      .split("\n")
      .map((line) => line.trim().split(/\s+/)[0])
      .filter((name): name is string => !!name && /^[a-z_]+$/.test(name)),
  );
}

const COLUMNS = schemaColumns();

type Row = Record<string, unknown>;

/** Minimaler D1-Mock: COUNT-Abfrage liefert `count`, Spalten-SELECTs projizieren `xorRows`. */
function mockDb(count: number, xorRows: Row[]) {
  const prepare = vi.fn((sql: string) => {
    const select =
      sql.match(/^\s*SELECT\s+(.+?)\s+FROM\s+smart_vorschlaege/is)?.[1] ?? "";
    if (!/COUNT\(\*\)/i.test(select)) {
      for (const col of select.split(",").map((c) => c.trim())) {
        if (!COLUMNS.has(col))
          throw new Error(`D1_ERROR: no such column: ${col}`);
      }
    }
    return {
      sql,
      bind: (...args: unknown[]) => ({ sql, args }),
    };
  });
  const batch = vi.fn(async (stmts: { sql: string }[]) =>
    stmts.map((s) => {
      if (/COUNT\(\*\)/i.test(s.sql)) return { results: [{ n: count }] };
      const select = s.sql.match(/^\s*SELECT\s+(.+?)\s+FROM/is)?.[1] ?? "";
      const cols = select.split(",").map((c) => c.trim());
      return {
        results: xorRows.map((r) =>
          Object.fromEntries(cols.map((c) => [c, r[c]])),
        ),
      };
    }),
  );
  return { db: { prepare, batch } as unknown as D1Database, prepare };
}

const xorRow = (related: boolean): Row => ({
  titel: "Entweder A oder B",
  payload_json: JSON.stringify({ related }),
});

describe("countOpenSmartSuggestions", () => {
  it("liest in der XOR-Abfrage nur Spalten, die es im Schema gibt", async () => {
    const { db, prepare } = mockDb(0, []);
    await countOpenSmartSuggestions(db, "team-a");
    const xorSql = prepare.mock.calls
      .map(([sql]) => sql)
      .find((sql) => sql.includes("kind = 'xor_candidate'"));
    expect(xorSql).toMatch(/SELECT payload_json, titel FROM smart_vorschlaege/);
  });

  it("zählt offene Vorschläge plus inhaltlich passende XOR-Kandidaten", async () => {
    const { db } = mockDb(3, [xorRow(true), xorRow(false), xorRow(true)]);
    expect(await countOpenSmartSuggestions(db, "team-a")).toBe(5);
  });

  it("verwirft XOR-Kandidaten ohne inhaltlichen Bezug und übersteht kaputtes JSON", async () => {
    const { db } = mockDb(2, [
      { titel: "Irgendwas", payload_json: "{kaputt" },
      { titel: "Nix", payload_json: null },
    ]);
    expect(await countOpenSmartSuggestions(db, "team-a")).toBe(2);
  });

  it("liefert 0, wenn D1 den Batch abbricht", async () => {
    const db = {
      prepare: () => ({ bind: () => ({}) }),
      batch: async () => {
        throw new Error("D1_ERROR");
      },
    } as unknown as D1Database;
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await countOpenSmartSuggestions(db, "team-a")).toBe(0);
    spy.mockRestore();
  });
});
