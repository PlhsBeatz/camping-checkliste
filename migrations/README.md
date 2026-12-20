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
   (wird ignoriert). Spaltentyp oder Constraint ändern = Tabelle neu aufbauen (Muster: `0026_users_einladungen_rollen.sql`).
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
| Unit-Tests | `schemaDb()` in `src/lib/__tests__/helpers/sqlite-d1.ts`; nur Tests einer Migration vor 2.0.0 (`schemaDb({ bis })`) bauen noch den alten Stand aus `src/lib/__tests__/fixtures/*-vor-2.0.0.sql` auf |

**Alte Migrationsdateien:** Sie bleiben hier, bis die Produktion sie mit dem Release 2.0.0 angewendet hat (der
Deploy führt `migrations apply` aus). Danach wandern die Dateien bis `0098` nach `docs/archive/migrations/` – Wrangler
ignoriert fehlende, bereits angewendete Dateien (in #248 mit `add_tags_system.sql` geprüft). Mit ihnen entfallen
die Fixtures vor 2.0.0 und die Tests der einzelnen Migrationen.

## Abgleich mit den echten Datenbanken (03.12.2026)

Verglichen wurden Tabellen, Spalten (Typ, `NOT NULL`, Default, Primärschlüssel), Indizes und Trigger.

| Quelle | Ergebnis gegen Produktion |
|---|---|
| **Produktion** (`camping-db`) | 84 Einträge in `d1_migrations`, entspricht genau den 84 Dateien (inkl. der Doppelungen und `add_tags_system.sql`). 67 Tabellen, 94 Indizes, 16 Trigger |
| **E2E-Fixture + Migrationen** | Inhaltlich identisch. Nur die Spaltenreihenfolge weicht in `mitreisende`, `packlisten_eintrag_mitreisende`, `transportmittel` ab (Tabellen wurden unterschiedlich neu aufgebaut; der Code greift über Spaltennamen zu) |
| **Staging** | Zusätzlich Tabelle `packliste_share_links` + Index aus der nie gemergten Migration `0080_packliste_share_links.sql` (Nur-Lese-Link, im Code wieder entfernt) |
| **Lokale Dev-DB** | Wie Staging (`packliste_share_links`); `0080_ausruestung_importe.sql` noch nicht lokal angewendet |
| **`schema.sql`** (Root, gelöscht) | Veraltet: 34 Tabellen und zahlreiche Spalten fehlten |

### Bereinigung (von Hand, nicht Teil des Deploys)

Staging und lokale Dev-DB von der verwaisten Tabelle befreien. Beide Datenbanken führen
`0080_packliste_share_links.sql` in `d1_migrations`; der Eintrag kann bleiben oder mit entfernt werden.

```sql
DROP INDEX IF EXISTS idx_packliste_share_links_urlaub;
DROP TABLE IF EXISTS packliste_share_links;
DELETE FROM d1_migrations WHERE name = '0080_packliste_share_links.sql';
```

## Altlasten in diesem Ordner

| Datei | Status |
|---|---|
| `0002_transport_mitreisenden.sql` / `0002_transport_mitreisenden_v2.sql` | Doppelte Nummer; die erste Fassung läuft in D1 nicht. Beide überall als angewendet geführt – nicht umbenennen |
| `0026_mitreisende_spalten.sql`, `0026_mitreisenden_gruppen_rollen.sql`, `0026_users_einladungen_rollen.sql` | Dreifache Nummer, gehören als Schritt 1–3 zusammen. Überall angewendet – nicht umbenennen |
| `add_tags_system.sql` | Unnummeriert, wäre bei einer frischen Kette nach `0080` gelaufen. In allen DBs angewendet, deshalb nach [`docs/archive/migrations/`](../docs/archive/migrations/) verschoben – Wrangler ignoriert fehlende, bereits angewendete Dateien |
| `scripts/baseline-d1-migrations-*.sql` | Einmalige Reparaturen von `d1_migrations` (bereits ausgeführt), bleiben als Nachweis |
