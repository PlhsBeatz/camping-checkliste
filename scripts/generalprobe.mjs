/**
 * Generalprobe der 2.0-Migration (#417): Zeilen je Tabelle zählen und vorher/nachher vergleichen.
 *
 *   node scripts/generalprobe.mjs zaehlen <datenbank> [--env <umgebung>] [--remote] --out <datei.json>
 *   node scripts/generalprobe.mjs vergleich <vorher.json> <nachher.json>
 *   node scripts/generalprobe.mjs leeren <datenbank> --env <umgebung> [--remote] --ja
 *
 * `zaehlen` liest nur (SELECT): je Tabelle die Zeilenzahl, bei Tabellen mit `mandant_id` die Verteilung auf
 * Teams und Zeilen ohne bzw. mit unbekanntem Team, dazu die letzte angewendete Migration.
 * `vergleich` meldet geänderte Zeilenzahlen bestehender Tabellen, neue Tabellen und jede Zeile ohne gültiges
 * Team – Exit-Code 1 bei Abweichungen. Ablauf: docs/release-2.0.0.md.
 *
 * `leeren` löscht alle Tabellen und Trigger, damit eine Kopie der Produktion eingespielt werden kann – nur für
 * Datenbanken auf `-staging` oder `-e2e` und nur mit `--ja`. Nie für die Produktion.
 *
 * Die JSON-Dateien enthalten nur Zahlen und Team-IDs, keine Inhalte.
 */
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const wrangler = join(root, "node_modules", "wrangler", "bin", "wrangler.js");

/** Tabellen, deren Zeilenzahl sich durch die Migrationen 0083–0098 erwartbar ändert (neu angelegte Zeilen) */
const ERWARTET_GEAENDERT = {
  mandanten: "Bestands-Team angelegt (0083)",
  mandant_mitglieder: "eine Mitgliedschaft je Konto (0083)",
  mandant_module: "alle Module für das Bestands-Team (0096)",
  d1_migrations: "neue Migrationen",
};

function abfrage(ziel, db, sql) {
  const out = execFileSync(
    process.execPath,
    [wrangler, "d1", "execute", db, ...ziel, "--json", "--command", sql],
    {
      cwd: root,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "inherit"],
      env: { ...process.env, CI: "true", WRANGLER_SEND_METRICS: "false" },
    },
  );
  return JSON.parse(out).map((r) => r.results ?? []);
}

function zaehlen(db, ziel) {
  const [tabellen] = abfrage(
    ziel,
    db,
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' ORDER BY name",
  );
  const namen = tabellen.map((t) => t.name);
  // Spalten aller Tabellen in einer Abfrage (pragma_table_info als Tabellenfunktion)
  const [spalten] = abfrage(
    ziel,
    db,
    `SELECT m.name AS tabelle FROM sqlite_master m, pragma_table_info(m.name) p
     WHERE m.type = 'table' AND p.name = 'mandant_id' AND m.name NOT LIKE '_cf_%'`,
  );
  const mitTeam = new Set(spalten.map((s) => s.tabelle));
  const hatMandanten = namen.includes("mandanten");

  // Je Tabelle eine Anweisung, in Paketen (eine Anfrage je Paket)
  const ergebnis = {
    datenbank: db,
    erstellt: new Date().toISOString(),
    tabellen: {},
  };
  const paket = 20;
  for (let i = 0; i < namen.length; i += paket) {
    const teil = namen.slice(i, i + paket);
    const sql = teil
      .map((t) =>
        mitTeam.has(t)
          ? `SELECT '${t}' AS tabelle, mandant_id AS team, COUNT(*) AS zeilen${
              hatMandanten
                ? `, (mandant_id IS NULL OR mandant_id NOT IN (SELECT id FROM mandanten)) AS ohne_team`
                : ", 0 AS ohne_team"
            } FROM "${t}" GROUP BY mandant_id`
          : `SELECT '${t}' AS tabelle, NULL AS team, COUNT(*) AS zeilen, 0 AS ohne_team FROM "${t}"`,
      )
      .join("; ");
    for (const zeilen of abfrage(ziel, db, sql)) {
      for (const z of zeilen) {
        const e = (ergebnis.tabellen[z.tabelle] ??= {
          zeilen: 0,
          mitTeamSpalte: mitTeam.has(z.tabelle),
          teams: {},
          ohneTeam: 0,
        });
        e.zeilen += z.zeilen;
        if (e.mitTeamSpalte) e.teams[z.team ?? "(leer)"] = z.zeilen;
        if (z.ohne_team) e.ohneTeam += z.zeilen;
      }
    }
    for (const t of teil)
      ergebnis.tabellen[t] ??= {
        zeilen: 0,
        mitTeamSpalte: mitTeam.has(t),
        teams: {},
        ohneTeam: 0,
      };
  }
  if (namen.includes("d1_migrations")) {
    const [[letzte]] = abfrage(
      ziel,
      db,
      "SELECT name, COUNT(*) OVER () AS anzahl FROM d1_migrations ORDER BY id DESC LIMIT 1",
    );
    ergebnis.letzteMigration = letzte?.name ?? null;
    ergebnis.migrationen = letzte?.anzahl ?? 0;
  }
  return ergebnis;
}

function leeren(db, ziel) {
  if (!/-(staging|e2e)$/.test(db))
    throw new Error(`${db}: leeren nur für Datenbanken auf -staging oder -e2e`);
  const [objekte] = abfrage(
    ziel,
    db,
    "SELECT type, name FROM sqlite_master WHERE type IN ('table', 'trigger', 'view') AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' ORDER BY rowid",
  );
  if (!objekte.length) return 0;
  // Erst Trigger/Views, dann Tabellen rückwärts (Kinder vor Eltern; D1 ignoriert foreign_keys = OFF)
  const sql = [
    "PRAGMA defer_foreign_keys = TRUE",
    ...objekte
      .filter((o) => o.type === "trigger")
      .map((o) => `DROP TRIGGER IF EXISTS "${o.name}"`),
    ...objekte
      .filter((o) => o.type === "view")
      .map((o) => `DROP VIEW IF EXISTS "${o.name}"`),
    ...objekte
      .filter((o) => o.type === "table")
      .reverse()
      .map((o) => `DROP TABLE IF EXISTS "${o.name}"`),
  ].join("; ");
  abfrage(ziel, db, sql);
  return objekte.filter((o) => o.type === "table").length;
}

function vergleich(vorher, nachher) {
  const fehler = [];
  const hinweise = [];
  for (const [t, v] of Object.entries(vorher.tabellen)) {
    const n = nachher.tabellen[t];
    if (!n) {
      fehler.push(`Tabelle ${t} fehlt nachher (vorher ${v.zeilen} Zeilen)`);
      continue;
    }
    if (n.zeilen !== v.zeilen) {
      const grund = ERWARTET_GEAENDERT[t];
      (grund ? hinweise : fehler).push(
        `${t}: ${v.zeilen} → ${n.zeilen}${grund ? ` (${grund})` : ""}`,
      );
    }
  }
  for (const [t, n] of Object.entries(nachher.tabellen)) {
    if (!vorher.tabellen[t]) hinweise.push(`neu: ${t} (${n.zeilen} Zeilen)`);
    if (n.ohneTeam > 0)
      fehler.push(`${t}: ${n.ohneTeam} Zeile(n) ohne gültiges Team`);
  }
  const ohneSpalte = Object.entries(nachher.tabellen)
    .filter(([, n]) => !n.mitTeamSpalte && n.zeilen > 0)
    .map(([t]) => t);
  console.log(
    `Vorher:  ${vorher.datenbank}, ${vorher.letzteMigration ?? "–"} (${Object.keys(vorher.tabellen).length} Tabellen)`,
  );
  console.log(
    `Nachher: ${nachher.datenbank}, ${nachher.letzteMigration ?? "–"} (${Object.keys(nachher.tabellen).length} Tabellen)`,
  );
  console.log(
    `\nTeams nachher: ${JSON.stringify(nachher.tabellen.mandanten?.zeilen ?? 0)} · Tabellen mit Zeilen ohne mandant_id-Spalte (global): ${ohneSpalte.join(", ") || "–"}`,
  );
  if (hinweise.length)
    console.log(`\nErwartete Änderungen:\n  ${hinweise.join("\n  ")}`);
  if (fehler.length) {
    console.log(`\n✖ Abweichungen:\n  ${fehler.join("\n  ")}`);
    process.exit(1);
  }
  console.log(
    "\n✔ Alle bestehenden Tabellen mit gleicher Zeilenzahl, jede Zeile mit gültigem Team.",
  );
}

function main() {
  const [befehl, ...args] = process.argv.slice(2);
  if (befehl === "zaehlen") {
    const db = args.find(
      (a, i) =>
        !a.startsWith("--") && !["--env", "--out"].includes(args[i - 1]),
    );
    const outIdx = args.indexOf("--out");
    const envIdx = args.indexOf("--env");
    if (!db || outIdx < 0)
      throw new Error(
        "Aufruf: zaehlen <datenbank> [--env <umgebung>] [--remote] --out <datei.json>",
      );
    const ziel = [
      args.includes("--remote") ? "--remote" : "--local",
      ...(envIdx >= 0 ? ["--env", args[envIdx + 1]] : []),
    ];
    const ergebnis = zaehlen(db, ziel);
    writeFileSync(args[outIdx + 1], JSON.stringify(ergebnis, null, 2) + "\n");
    const summe = Object.values(ergebnis.tabellen).reduce(
      (s, t) => s + t.zeilen,
      0,
    );
    console.log(
      `${db}: ${Object.keys(ergebnis.tabellen).length} Tabellen, ${summe} Zeilen, letzte Migration ${ergebnis.letzteMigration ?? "–"} → ${args[outIdx + 1]}`,
    );
  } else if (befehl === "leeren") {
    const db = args.find(
      (a, i) => !a.startsWith("--") && args[i - 1] !== "--env",
    );
    const envIdx = args.indexOf("--env");
    if (!db || envIdx < 0 || !args.includes("--ja")) {
      throw new Error(
        "Aufruf: leeren <datenbank> --env <umgebung> [--remote] --ja",
      );
    }
    const ziel = [
      args.includes("--remote") ? "--remote" : "--local",
      "--env",
      args[envIdx + 1],
    ];
    console.log(`${db}: ${leeren(db, ziel)} Tabellen gelöscht.`);
  } else if (befehl === "vergleich" && args.length === 2) {
    vergleich(
      JSON.parse(readFileSync(args[0], "utf8")),
      JSON.parse(readFileSync(args[1], "utf8")),
    );
  } else {
    console.error(
      "Aufruf: node scripts/generalprobe.mjs zaehlen … | vergleich <vorher.json> <nachher.json>",
    );
    process.exit(1);
  }
}

if (
  process.argv[1] &&
  fileURLToPath(import.meta.url) === resolve(process.argv[1])
)
  main();
