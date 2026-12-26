# Camping Packliste App

Eine Web-App zum Planen und Abhaken von Camping-Packlisten: Ausrüstung, Urlaube, Mitreisende und Campingplätze an einem Ort — mit Offline-Nutzung als **Progressive Web App (PWA)** und Synchronisation, wenn wieder eine Verbindung besteht.

## Überblick

Die App richtet sich an alle, die vor der Fahrt nicht nur eine statische Liste brauchen, sondern **Mengen nach Reisedauer und Personen**, **mehrere Urlaube** und eine **gemeinsame Ausrüstungsdatenbank** nutzen möchten. Kern ist die interaktive **Packliste** pro Urlaub; ergänzend gibt es einen Reiseplan, Auswertungen, Stammdaten und Hilfstools für unterwegs.

## Funktionen

### Packliste & Planung

- **Heute** (`/`) — Überblick: nächster Urlaub, Packfortschritt, fällige Wartungen, Hinweise.
- **Packliste** (`/packliste`) — Gepackt-Markierung, Suche, Filter, Kategorien; Mengenlogik nach Reisetagen und Mitreisenden; Druckansicht.
- **Pack-Status** (`/pack-status`) — Fortschritt je Person und Transportmittel.
- **Urlaube** (`/urlaube`) — Reiseplan als Zeitleiste mit Stationen, Fahrtabschnitten, Rastplätzen, Wetter und Buchungen.
- **Ausrüstung** (`/ausruestung`) — Inventar mit Tags, Lebensdauer, Import aus Excel/CSV.
- **Campingplätze** (`/campingplaetze`) und **Rastplätze** (`/rastplaetze`) — mit Fotos, Standort, Platzplan.
- **Buchungsimport** — weitergeleitete Buchungsbestätigungen per E-Mail einlesen (optional mit KI-Auswertung).

### Tools

- **Wartung** und **Verbrauch** — Fälligkeiten mit Erinnerungen, Gas-/Wasser-/Stromverbrauch.
- **Sonnenausrichtung** — Kompass, Sonnenstand, Satellitenbild, Wohnwagen virtuell platzieren.
- **Checklisten**, **Vorschläge**, **Optimierungen**.

### Zusammenarbeit & Rechte

- **Teams** (ab 2.0.0): Daten gehören einem Team; ein Konto kann zu mehreren Teams gehören und wechselt über den Teamwechsler. Rollen je Team: Inhaber, Admin, Mitglied ([docs/glossar.md](docs/glossar.md)).
- **Mitreisende** und Haushalte, **Einladungen** per Link (`/einladung/[token]`).
- **Module** je Team zuschaltbar (Wartung, Verbrauch, Buchungsimport, KI …); der **Betreiber** der Installation verwaltet Teams, Lizenzen und Kontingente unter `/betrieb` ([docs/betrieb.md](docs/betrieb.md)).
- **Echtzeit-Synchronisation** der Packliste zwischen Geräten (Durable Object).
- **Integrationen**: Home Assistant, iCal-Kalender, Webhooks ([docs/HOME_ASSISTANT.md](docs/HOME_ASSISTANT.md)).

### Offline & PWA

- Installation auf dem Homescreen, Offline-Lesen aus IndexedDB, Änderungen in einer Warteschlange, Abgleich bei erneuter Verbindung.
- Web-Push-Benachrichtigungen (Wartung, Restzahlungen, Packen …).

## Architektur

```mermaid
flowchart LR
  subgraph Gerät
    UI["PWA (Next.js / React)"]
    IDB[("IndexedDB<br/>Dexie: Cache + Outbox")]
    SW["Service Worker<br/>(Serwist)"]
    UI <--> IDB
    UI <--> SW
  end

  subgraph Cloudflare
    W["Worker<br/>(OpenNext + worker.ts)"]
    DO["Durable Object<br/>PackingSyncDO"]
    D1[("D1<br/>camping-db")]
    R2[("R2<br/>Fotos, Buchungsmails, Backups")]
    CRON["Cron<br/>stündlich Tageslauf je Team · 02:30 Backup"]
    MAIL["Email Routing<br/>Buchungsimport"]
  end

  EXT["Fremd-APIs (optional)<br/>Google Maps/Places · OpenRouter · GitHub"]

  UI -- "HTTPS /api/**" --> W
  UI -- "WebSocket /api/packing-sync/ws" --> DO
  W --> D1
  W --> R2
  W --> DO
  CRON --> W
  MAIL --> W
  W --> EXT
```

- **Worker** (`worker.ts`): leitet Seiten und `/api/**` an Next.js weiter, WebSockets an das Durable Object, verarbeitet Cron-Läufe (`scheduled`) und eingehende Buchungsmails (`email`).
- **D1** ist die einzige Datenquelle; Zugriff über Fachmodule in `src/lib/db/`. API-Routen nutzen `withAuth` aus `src/lib/api-handler.ts`, das das aktive Team aus dem Login-Token liefert; jede Abfrage filtert nach `mandant_id` ([docs/architektur-mandanten.md](docs/architektur-mandanten.md)).
- **Durable Object** `PackingSyncDO`: eine Instanz je Team und Urlaub, verteilt Packlisten-Änderungen an alle verbundenen Geräte.
- **R2**: Dateien eines Teams unter `m/<team>/…`.
- **Client**: TanStack Query für Server-Daten, Dexie für Offline-Cache und Outbox, Konflikte nach „letzte Änderung gewinnt“.

## Technologie

| Bereich | Technologie |
|---|---|
| Framework | [Next.js](https://nextjs.org/) 15 (App Router), React 19 |
| UI | Tailwind CSS, [Radix UI](https://www.radix-ui.com/) / shadcn, Lucide Icons |
| Deployment | [OpenNext](https://opennext.js.org/) für [Cloudflare Workers](https://workers.cloudflare.com/) |
| Daten | Cloudflare D1 (SQLite), R2 (Dateien) |
| Offline | [Dexie](https://dexie.org/) (IndexedDB), Service Worker über [Serwist](https://serwist.pages.dev/) |
| Echtzeit | Cloudflare Durable Object |
| Tests | Vitest (Logik), Playwright (Smoke-Tests) |

## Lokale Entwicklung

Voraussetzungen: **Node.js** (aktuelle LTS) und **pnpm** (Version in `package.json` → `packageManager`).

```powershell
pnpm install
```

```powershell
pnpm dev
```

Danach [http://localhost:3000](http://localhost:3000) öffnen. Lokale Secrets stehen in `.dev.vars` (Vorlage `.dev.vars.example`), öffentliche Build-Variablen in `.env.local` (Vorlage `.env.example`). Beide Dateien nie committen.

| Befehl | Zweck |
|---|---|
| `pnpm dev` | Dev-Server mit lokaler D1/R2 (Wrangler), Turbopack |
| `pnpm dev:webpack` | Dev-Server mit Webpack (Rückfall, braucht mehr Speicher) |
| `pnpm exec tsc --noEmit` | Typprüfung |
| `pnpm lint` | ESLint |
| `pnpm test` | Unit-Tests (Vitest, `src/**/*.test.ts`) |
| `pnpm test:e2e` | Smoke-Tests (Playwright, eigene lokale D1) |
| `pnpm analyze` | Bundle-Analyse |
| `pnpm build:worker` / `pnpm preview` | OpenNext-Build bzw. lokale Vorschau als Worker |
| `pnpm cf-typegen` | `env.d.ts` aus `wrangler.jsonc` neu erzeugen |
| `pnpm release …` | Release vorbereiten ([docs/github-workflow.md](docs/github-workflow.md)) |

Lokale Migrationen: `npx wrangler d1 migrations apply camping-db --local`.

## Umgebungsvariablen und Secrets

Secrets im Worker: `pnpm exec wrangler secret put <NAME>` (Staging zusätzlich `--env staging`), lokal in `.dev.vars`.
Funktionen mit Fremd-APIs sind optional; fehlt der Schlüssel, meldet die jeweilige Funktion das bzw. weicht auf eine einfachere Variante aus.

### Worker (Laufzeit)

| Name | Pflicht | Wofür | Ohne Wert |
|---|---|---|---|
| `JWT_SECRET` | **ja** | Signatur der Login-Tokens, mind. 32 Zeichen, je Umgebung eigenes | Login nicht möglich |
| `BUCHUNGSMAIL_ADRESSE` | optional | Basis der Buchungsimport-Adresse (Variable in `wrangler.jsonc`), je Team `basis+<token>@…` | kein Buchungsimport per Mail |
| `INTEGRATION_CRON_SECRET` | empfohlen | Täglicher Cron-Lauf (Erinnerungen, iCal, Home-Assistant-Events) | Tageslauf wird übersprungen |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | optional | Web-Push-Benachrichtigungen (`VAPID_SUBJECT` z. B. `mailto:…`) | keine Push-Nachrichten |
| `GOOGLE_MAPS_API_KEY` | optional | Serverseitig: Routen/Fahrzeiten, Places-Details und -Fotos. In der Google Cloud Console muss **Places API (New)** aktiviert und beim Schlüssel erlaubt sein, ohne Beschränkung auf Websites/Referrer; Ablehnungen stehen als „Google-API lehnt Aufruf ab“ im Worker-Log | Luftlinien-Schätzung, keine Platzdaten aus Google |
| `GOOGLE_DISTANCE_MATRIX_API_KEY` | optional | Ersatz für `GOOGLE_MAPS_API_KEY` nur für Routen | – |
| `OPENROUTER_API_KEY` | optional | KI: Buchungsanalyse, Kategorievorschläge, Platzplan-Recherche, Wohnwagen-Katalog | KI-Funktionen nicht verfügbar |
| `GITHUB_TOKEN` | optional | Feedback als GitHub-Issue, Release-Anzeige (fine-grained, Issues R/W) | Feedback und Releases-Anzeige aus |
| `GITHUB_REPO` | optional | Ziel-Repo für Feedback (`owner/name`) | `PlhsBeatz/camping-checkliste` |
| `NEXT_PUBLIC_APP_URL` | für Mailversand | Öffentliche Adresse der App (`https://…`) für Links in E-Mails; außerdem Basis für Einladungslinks, wenn kein Host-Header vorliegt | keine E-Mails mit Links; Einladungen: Host aus der Anfrage |
| `MAIL_TRANSPORT` | optional | E-Mail-Versand für „Passwort vergessen“ ([Mail-Schnittstelle](#e-mail-versand-und-buchungsmail-import)): `none` oder `http` | `none` – es werden keine Mails verschickt |
| `MAIL_HTTP_API_KEY`, `MAIL_FROM`, `MAIL_HTTP_PROVIDER` | bei `http` | API-Schlüssel des Versanddienstes (Secret), Absender (`CampCheck <noreply@example.de>`), Dienst (Standard `brevo`) | Versand bleibt aus |
| `DATENSCHUTZ_KONTAKT` | optional | Kontakt für Auskunft/Löschung auf `/datenschutz` (#411), z. B. eine E-Mail-Adresse; als Variable in `wrangler.jsonc` oder im Dashboard | ohne: Verweis auf die einladende Person |
| `LOG_LEVEL` | optional | `debug` · `info` · `warn` · `error` ([docs/monitoring.md](docs/monitoring.md)) | `info` |
| `EXPORT_R2_BATCH_LIMIT`, `REOPTIMIZE_*` | optional | Stellschrauben für Export und Foto-Nachoptimierung (Free-Tier-Grenzen) | kleine Standardwerte |

Bindings (in `wrangler.jsonc`, keine Secrets): `DB` (D1), `CAMPING_PHOTOS` (R2), `PACKING_SYNC_DO` (Durable Object), `ASSETS`.

### E-Mail-Versand und Buchungsmail-Import

**Versand** läuft über die Schnittstelle `MailTransport` (`src/lib/mail/mail-transport.ts`, `send({ to, subject, text, html })`), ausgewählt per `MAIL_TRANSPORT`:

| Wert | Stand | Variablen |
|---|---|---|
| `none` | Standard, umgesetzt – verschickt nichts (Einladungslinks werden von Hand geteilt) | – |
| `smtp` | geplant – beliebiger Anbieter über TCP-Sockets (`cloudflare:sockets`, STARTTLS) | `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `MAIL_FROM` |
| `http` | umgesetzt – HTTP-API von Brevo, Einrichtung in [docs/betrieb.md](docs/betrieb.md#e-mail-versand-einrichten) | `MAIL_HTTP_API_KEY`, `MAIL_FROM`, `NEXT_PUBLIC_APP_URL`, optional `MAIL_HTTP_PROVIDER` |
| `cloudflare` | geplant – Cloudflare Email Service (`send_email`-Binding), freie Empfänger nur im bezahlten Workers-Tarif | `MAIL_FROM` |

Unbekannte Werte und unvollständige Einstellungen fallen mit einer Warnung im Log auf `none` zurück.

**Empfang** (Buchungsimport) läuft über Cloudflare Email Routing auf den Worker (`email()` in `worker.ts`). Angenommen werden nur Mails bekannter Absender:
- **immer** die Login-Adressen der Konten, die Urlaube bearbeiten dürfen (Inhaber und Admins, Fähigkeit `canImportBookingMail`) – das deckt das Weiterleiten aus dem eigenen Postfach ab, auch automatisch (z. B. Gmail, `+…`-Zusatz wird ignoriert);
- **zusätzlich** die unter *Einstellungen → Integrationen → Buchungsmails: erlaubte Absender* eingetragenen Adressen oder `@domain` (inkl. Subdomains), z. B. ein weiteres Postfach oder ein Campingplatz, der direkt an die Import-Adresse schickt.

Geprüft werden Umschlag-Absender und `From:`-Kopf. Mails unbekannter Absender werden ohne Rückmeldung verworfen, mit Domain im Log vermerkt (`Buchungsmail von unbekanntem Absender verworfen`) und auf der Einstellungskarte gezählt (Anzahl, letzte Domain). Hinweis: Absenderangaben lassen sich fälschen – die Prüfung hält Zufallstreffer und Kosten fern, ersetzt aber keine SPF-/DKIM-Auswertung.

### Build (GitHub Actions bzw. `.env.local`)

| Name | Pflicht | Wofür |
|---|---|---|
| `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY` | optional | Karten im Browser; Schlüssel auf die eigene Domain beschränken |
| `NEXT_PUBLIC_APP_BUILD_ID` | automatisch | Git-SHA, Anzeige unter Einstellungen → Infos zur App |

### GitHub Actions (Repo-Secrets)

| Name | Wofür |
|---|---|
| `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` | Deploy, Migrationen |
| `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY` | Build |
| `GH_PROJECT_TOKEN` | Project-Sync und Release-Workflow ([docs/github-workflow.md](docs/github-workflow.md)) |

## Einrichtung von null an

1. **Ressourcen anlegen** und die IDs in `wrangler.jsonc` eintragen:

   ```powershell
   pnpm exec wrangler d1 create camping-db
   ```

   ```powershell
   pnpm exec wrangler r2 bucket create camping-packliste-photos
   ```

2. **Schema einspielen.** Die Migrationskette baut keine leere Datenbank auf; das Skript spielt das Basisschema 2.0.0 ein und danach neuere Migrationen (bricht ab, wenn die Datenbank nicht leer ist; Details: [migrations/README.md](migrations/README.md)):

   ```powershell
   node scripts/db-neu-aufsetzen.mjs camping-db --remote
   ```

3. **Secrets setzen**, mindestens `JWT_SECRET` (siehe Tabelle oben).
4. **Deployen**: über den Workflow „Deploy“ (Release auf `main`) oder lokal `pnpm run deploy` (`pnpm deploy` ist ein eingebauter pnpm-Befehl).
5. **Ersteinrichtung**: `/bootstrap` aufrufen und das erste Konto anlegen – es wird Inhaber des Teams „Mein Team“ (nur bei leerer Benutzertabelle möglich).
6. **Betreiber festlegen** (für weitere Teams, Module, Kontingente) und optional `/betrieb` mit Cloudflare Access schützen: [docs/betrieb.md](docs/betrieb.md).
7. Optional: Email Routing der Domain auf den Worker leiten (Buchungsimport, Subadressierung für `+<token>` einschalten), Home Assistant anbinden ([docs/HOME_ASSISTANT.md](docs/HOME_ASSISTANT.md)).

Eine zweite Umgebung zum Testen: [docs/staging.md](docs/staging.md).

## Backup und Wiederherstellung

| Weg | Was | Wiederherstellen |
|---|---|---|
| **D1 Time Travel** | ganze DB zu jedem Zeitpunkt der letzten 7 Tage | überschreibt die ganze DB |
| **Tägliches Backup nach R2** (Cron 02:30 UTC) | JSON-Komplettexport, 14 Tage + 6 Monatsstände | Import über Einstellungen → Datensicherung (Merge nach ID) |
| **Export in der App** | Einstellungen → Datensicherung, optional mit Fotos als ZIP | wie oben |

Fotos liegen nur in R2 und sind in den JSON-Backups nicht enthalten. Befehle und Ablauf: [docs/backup.md](docs/backup.md).

## Betrieb und Mitarbeit

- [Betrieb mit mehreren Teams](docs/betrieb.md) · [Architektur der Team-Trennung](docs/architektur-mandanten.md) · [Release 2.0.0: Generalprobe und Rückfallplan](docs/release-2.0.0.md)
- [Logging und Monitoring](docs/monitoring.md)
- [Backups und Wiederherstellung](docs/backup.md)
- [Staging](docs/staging.md)
- [GitHub-Workflow, Releases, Issues](docs/github-workflow.md) · Änderungen: [CHANGELOG.md](CHANGELOG.md) (aus [docs/releases/](docs/releases/))
- [Mehrsprachigkeit](docs/i18n.md) · [Glossar](docs/glossar.md)
- [Design-Standards](docs/DESIGN.md) · Projektregeln für KI-Assistenten: [CLAUDE.md](CLAUDE.md), `.cursor/rules/`
- [Datenbank-Migrationen](migrations/README.md)
- Alte Sitzungsprotokolle und Anleitungen: [docs/archive/](docs/archive/)

---

Das Repository ist öffentlich einsehbar; Lizenz und Weitergabe sind noch nicht festgelegt (siehe #254).
