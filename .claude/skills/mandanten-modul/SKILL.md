---
name: mandanten-modul
description: Ein Fachmodul der Camping-Checkliste auf Mandantentrennung umstellen (Issue #403, „… je Team“) – Datenschicht mit mandantId, Routen mit tenant.id, eindeutige Schlüssel je Team per Migration, SQL-Wächter und Isolationstest. Nutzen, wenn ein Modul/eine Tabelle „je Team“ werden soll oder ein Mandanten-PR vorbereitet wird.
---

# Fachmodul auf Mandanten umstellen (#403)

Hintergrund: `docs/plan-2.0.0.md` §5 (Datenmodell, erzwungene Trennung, Sonderfälle). Bisherige PRs als
Vorlage: Checklisten (`d4f2844`), Wartung/Optimierungen (`adf1160`), Verbrauch (`0230633`),
Urlaube/Transport (`e77468c`), Packliste (`5b39e9e`), Ausrüstung/Kategorien/Tags (`7110a30`).
Bei Unklarheit den passenden Vorgänger-Commit mit `git show <sha>` ansehen.

## 0. Vorbereitung

- Eigener Branch `feat/mandanten-<modul>` von aktuellem `main`; Commit-Titel
  `feat(mandanten): <Modul> je Team (#403)`, PR mit `Teil von #403`.
- Offene Tabellen ermitteln: alle Tabellen mit `mandant_id` (`mandanten-schema.test.ts`) minus
  `UMGESTELLTE_TABELLEN` in `src/lib/__tests__/mandanten-sql-waechter.test.ts`.
- Modul abgrenzen: Tabellen des Moduls + alle Dateien, die sie per SQL anfassen:
  `rg -n "\b(FROM|INTO|UPDATE|JOIN)\s+<tabelle>\b" src`.
- Zuerst die Tabellen im Wächter eintragen (Schritt 4) und `pnpm test mandanten-sql-waechter` laufen lassen –
  die Fehlerliste ist die Arbeitsliste.

## 1. Datenschicht (`src/lib/db/<modul>.ts` und Helfer in `src/lib/`)

- Jede exportierte Funktion bekommt `mandantId: string` als **ersten Parameter nach `db`**.
- Jede Anweisung nennt `mandant_id`:
  - `SELECT … WHERE … AND mandant_id = ?`, bei JOINs auf **beiden** Tabellen (`AND x.mandant_id = ?`).
  - `INSERT INTO t (…, mandant_id) VALUES (…, ?)`; Kindzeilen erben das Team vom Elternteil:
    `INSERT … SELECT …, e.mandant_id FROM eltern e WHERE e.id = ? AND e.mandant_id = ?`.
  - `UPDATE`/`DELETE … WHERE id = ? AND mandant_id = ?`; Rückgabe über `meta.changes > 0`.
- **Verweise im selben Team prüfen** (Kategorie, Urlaub, Gegenstand, Transportmittel, Tag, Mitreisender …):
  fremde IDs verhalten sich wie unbekannte → `null`/`false` → Route antwortet 404. Nie verraten, dass die ID
  in einem anderen Team existiert.
- Abfragezahl klein halten (Free Tier): Team-Prüfung in dieselbe Anweisung ziehen statt Extra-Query;
  `db.batch` für mehrere Schreibvorgänge.
- Ungenutzte Funktionen beim Umstellen entfernen statt mitzuziehen.

## 2. Routen (`src/app/api/**/route.ts`)

- Handler bekommen `tenant` aus `withAuth` und reichen `tenant.id` weiter:
  `async ({ db, body, tenant }) => … getX(db, tenant.id, …)`.
- Keine eigene Team-Ermittlung, kein Team aus Body/Query.
- Nicht gefunden (auch fremdes Team) → `throw new ApiError(404, …)` mit Code aus `api-error-codes.ts`.
- Crons/Durable Objects/Push ohne Request-Team: Team aus dem Eltern-Datensatz lesen (z. B. Urlaub) und im
  Wächter unter `AUSNAHMEN` bzw. `URLAUBE_ALLE_TEAMS_ERLAUBT` mit Begründung eintragen.

## 3. Eindeutige Schlüssel je Team (Migration, nur falls nötig)

Ein `UNIQUE(titel)`/`UNIQUE(schluessel)` verhindert, dass zwei Teams denselben Namen nutzen.

- Index-basiertes UNIQUE: Index löschen, `CREATE UNIQUE INDEX … ON t(mandant_id, titel)`.
- Eingebautes UNIQUE in `CREATE TABLE`: **Neuaufbau** nötig. Muster `docs/archive/migrations/0085_…` und `0086_…`:
  - Kopfkommentar: warum, welche Verweise betroffen, was gesichert wird.
  - `PRAGMA defer_foreign_keys = true;` (`foreign_keys=OFF` wirkt in D1 nicht; Migration läuft in einer Transaktion).
  - Kindtabellen mit `ON DELETE CASCADE` werden beim `DROP` mitgelöscht → vorher in `*_sicherung` kopieren,
    danach zurückspielen.
  - `ON DELETE RESTRICT`-Verweise: sichern, auf Platzhalter `'__umbau__' || id` setzen, nach dem Neuaufbau zurückspielen.
  - Spalten, Defaults (Default `'mandant_bestand'` **bleibt**, Plan §5.1 Punkt 4), Indizes, Trigger und
    `updated_at` vollständig übernehmen; Zeitstempel-Trigger, die beim Zurückspielen feuern würden, kurz entfernen
    und neu anlegen.
  - Sicherungstabellen am Ende droppen.
- Nächste freie Nummer in `migrations/`; lokal nur
  `npx wrangler d1 migrations apply camping-db --local` – **nie `--remote`**, nie `d1 execute --file`.

## 4. Tests (Pflicht)

1. **SQL-Wächter** `src/lib/__tests__/mandanten-sql-waechter.test.ts`: Tabellen des Moduls unter einem
   Kommentar `// <Modul> (#403)` in `UMGESTELLTE_TABELLEN`. Tabellen ohne App-SQL in `OHNE_APP_SQL` mit Begründung.
2. **Isolationstest** `src/lib/__tests__/<modul>-mandanten.test.ts` (Vorlage `ausruestung-mandanten.test.ts`):
   - `schemaDb()` + `asD1()` aus `./helpers/sqlite-d1`, Team A = `BESTAND_MANDANT_ID`, Team B = `'team-b'`
     per `INSERT INTO mandanten`.
   - Team B sieht keine Daten von A (Listen leer), kann sie nicht ändern/löschen (`false`/`null`), Zeilen bleiben.
   - Gleicher Titel/Schlüssel in beiden Teams erlaubt (falls Schritt 3).
   - Verweise auf fremde Datensätze werden abgelehnt; neue Zeilen tragen das richtige `mandant_id`.
3. **Migrationstest** `src/lib/__tests__/migration-<nr>-<kurz>.test.ts` bei jedem Neuaufbau
   (Vorlage `migration-0086-titel-je-team.test.ts`): `schemaDb({ bis: MIGRATION })`, Altdaten inkl. Kind- und
   Verweiszeilen einfügen, Migration in `BEGIN`/`COMMIT` ausführen, prüfen: alle Zeilen, Verweise, Zeitstempel und
   `mandant_id = 'mandant_bestand'` erhalten; Titel in zwei Teams möglich; altes UNIQUE greift nicht mehr.
4. Bestehende Routen-/E2E-Tests, die Signaturen aufrufen, anpassen.

## 5. Abschluss

- `pnpm exec tsc --noEmit`, `pnpm lint`, `pnpm test` – alles grün.
- Agent `regelpruefer` über den Diff laufen lassen; bei Datenschicht-Änderungen zusätzlich `/security-review`.
- `docs/plan-2.0.0.md` aktualisieren, falls eine Entscheidung oder ein Sonderfall (Cron, R2, DO) dazukam.
- Commit-Text wie die Vorgänger: Stichpunkte zu Datenschicht, Verweisprüfung, Migration, Wächter, Tests.
- Nichts deployen, keine Version ändern.
