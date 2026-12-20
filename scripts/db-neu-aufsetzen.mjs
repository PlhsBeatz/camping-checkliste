#!/usr/bin/env node
/**
 * Neue, leere D1-Datenbank einrichten (#356): Basisschema einspielen, danach neuere Migrationen.
 *
 *   node scripts/db-neu-aufsetzen.mjs <datenbank> [--env <umgebung>] [--remote]
 *
 * Ohne `--remote` lokal (Wrangler-Standard). Bricht ab, wenn die Datenbank schon Tabellen hat –
 * das Basisschema ist nur für leere Datenbanken; bestehende bleiben bei `migrations apply`.
 * Die Kette in migrations/ baut keine leere Datenbank auf (siehe migrations/README.md).
 */
import { execFileSync } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const BASISSCHEMA = "migrations/baseline/2.0.0.sql";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const wrangler = join(root, "node_modules", "wrangler", "bin", "wrangler.js");

/** Wrangler-D1-Aufruf mit festen Zielargumenten (`--local`/`--remote`, `--env`) */
export function d1(ziel, args, { json = false } = {}) {
  const out = execFileSync(
    process.execPath,
    [wrangler, "d1", ...args, ...ziel, ...(json ? ["--json"] : [])],
    {
      cwd: root,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "inherit"],
      env: { ...process.env, CI: "true", WRANGLER_SEND_METRICS: "false" },
    },
  );
  return json ? JSON.parse(out) : out;
}

/** Basisschema + Migrationsstand einspielen, danach neuere Migrationen anwenden */
export function basisschemaEinspielen(db, ziel) {
  d1(ziel, ["execute", db, "--file", BASISSCHEMA]);
  d1(ziel, ["migrations", "apply", db]);
}

function main() {
  const args = process.argv.slice(2);
  const db = args.find(
    (a, i) => !a.startsWith("--") && args[i - 1] !== "--env",
  );
  if (!db) {
    console.error(
      "Aufruf: node scripts/db-neu-aufsetzen.mjs <datenbank> [--env <umgebung>] [--remote]",
    );
    process.exit(1);
  }
  const envIdx = args.indexOf("--env");
  const ziel = [
    args.includes("--remote") ? "--remote" : "--local",
    ...(envIdx >= 0 ? ["--env", args[envIdx + 1]] : []),
  ];
  const [res] = d1(
    ziel,
    [
      "execute",
      db,
      "--command",
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'",
    ],
    { json: true },
  );
  const tabellen = (res?.results ?? []).map((r) => r.name);
  if (tabellen.length > 0) {
    console.error(
      `${db} ist nicht leer (${tabellen.length} Tabellen) – Basisschema nur für neue Datenbanken.`,
    );
    process.exit(1);
  }
  basisschemaEinspielen(db, ziel);
  console.log(`${db} eingerichtet (${BASISSCHEMA} + neuere Migrationen).`);
}

if (
  process.argv[1] &&
  fileURLToPath(import.meta.url) === resolve(process.argv[1])
)
  main();
