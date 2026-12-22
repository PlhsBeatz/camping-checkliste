# Datenbank-Migrationen (D1)

Wrangler wendet die Dateien in diesem Ordner in Namensreihenfolge an und merkt sich in der Tabelle
`d1_migrations` nur den **Dateinamen**. Daraus folgen die Regeln unten.

## Regeln für neue Migrationen

1. Name `NNNN_kurzbeschreibung.sql`, Nummer = höchste vorhandene + 1, nur Kleinbuchstaben, Ziffern, `_`.
   Ein Test (`src/lib/__tests__/migrations.test.ts`) prüft Format, doppelte Nummern und Lücken.
2. Auf Feature-Branches vor dem Merge gegen `main` prüfen, ob die Nummer inzwischen vergeben ist.
   Eine verworfene Migration nie in Staging oder einer geteilten DB anwenden (siehe Befund unten).
3. **Bereits angewendete Dateien nie umbenennen oder inhaltlich ändern** – Wrangler würde eine
   umbenannte Datei erneut anwenden. Korrekturen immer als neue Migration.
4. Nur Anweisungen, die D1 kann: kein `ALTER TABLE … ADD CONSTRAINT`, kein `PRAGMA foreign_keys = OFF`
   (wird ignoriert). Spaltentyp oder Constraint ändern = Tabelle neu aufbauen (Muster im Archiv:
   [`0086_kategorien_vorlagen_titel_je_team.sql`](../docs/archive/migrations/0086_kategorien_vorlagen_titel_je_team.sql)).
5. Lokal anwenden: `npx wrangler d1 migrations apply camping-db --local`. Remote wendet nur der
   Deploy-Workflow an (`.github/workflows/deploy.yml` bzw. `deploy-staging.yml`).

## Frische Datenbank aufbauen

**Die Kette ab `0001_initial.sql` baut keine leere DB auf.** Die Produktion wurde ursprünglich von Hand
angelegt; `d1_migrations` wurde am 14.07.2026 nachträglich befüllt (`scripts/baseline-d1-migrations-record.sql`).
Schon `0002_transport_mitreisenden.sql` scheitert in D1 (`ADD CONSTRAINT`).

Stattdessen gibt es das **Basisschema** [`baseline/2.0.0.sql`](baseline/2.0.0.sql) (#356):

- Erzeugt am 20.12.2026 aus Staging (= Schema der Produktion + alle Migrationen bis `0098`), ohne Nutzdaten, mit der
  Spaltenreihenfolge der Produktion, ohne die verwaiste Tabelle `packliste_share_links`. Startdaten wie in der Kette:
  Team `mandant_bestand` mit allen Modulen.
- Trägt alle darin enthaltenen Migrationen in `d1_migrations` ein; danach wendet `migrations apply` nur neuere an.
- Inhaltlich identisch mit dem früheren Weg (Schema-Snapshot + Kette): Tabellen, Spalten (Typ, `NOT NULL`, Default,
  Primärschlüssel), Fremdschlüssel, Indizes und Trigger – geprüft in `src/lib/__tests__/migrations.test.ts`.
- Behält die Altspalten `users.role`, `users.mitreisender_id`, `mitreisende.user_id` (ungenutzt, siehe Plan 2.0.0 §5),
  weil es der Produktion gleichen muss.
- Wird nie geändert. Schemaänderungen bleiben neue Migrationen in diesem Ordner.

| Ziel | Vorgehen |
|---|---|
| Neue Datenbank (Produktion, Staging, lokal) | `node scripts/db-neu-aufsetzen.mjs <datenbank> [--env <umgebung>] [--remote]` – bricht ab, wenn die DB nicht leer ist |
| E2E-Tests | automatisch über `e2e/prepare-db.mjs` (nutzt dasselbe Skript) |
| Unit-Tests | `schemaDb()` in `src/lib/__tests__/helpers/sqlite-d1.ts`; Tests einer neuen Migration mit Altdaten über `schemaDb({ bis: '<datei>' })` |

**Alte Migrationsdateien:** Die Kette `0001`–`0098` liegt seit dem 22.12.2026 in
[`docs/archive/migrations/`](../docs/archive/migrations/), nachdem die Produktion sie mit dem Release 2.0.0 angewendet
hatte. Wrangler ignoriert fehlende, bereits angewendete Dateien (in #248 mit `add_tags_system.sql` geprüft). Die
Fixtures vor 2.0.0 und die Tests der einzelnen Migrationen sind mit entfallen; der Test in `migrations.test.ts`
prüft, dass das Basisschema genau die archivierten Dateien als angewendet führt und neue Nummern bei `0099` beginnen.

## Historie

Der Abgleich mit den echten Datenbanken vom 03.12.2026, die Bereinigung der verwaisten Tabelle
`packliste_share_links` und die Altlasten der Kette (doppelte Nummern `0002`/`0026`, `add_tags_system.sql`) betreffen
nur die archivierten Dateien. Sie stehen in der Git-Historie dieser Datei (vor dem Archivieren) und in #248.
