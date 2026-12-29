# Architektur und Entwicklung

Für alle, die am Code mitarbeiten. Alle Umgebungsvariablen: [installation.md](installation.md#umgebungsvariablen-und-secrets).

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
- **D1** ist die einzige Datenquelle; Zugriff über Fachmodule in `src/lib/db/`. API-Routen nutzen `withAuth` aus `src/lib/api-handler.ts`, das das aktive Team aus dem Login-Token liefert; jede Abfrage filtert nach `mandant_id` ([docs/architektur-mandanten.md](architektur-mandanten.md)).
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
| `pnpm release …` | Release vorbereiten ([docs/github-workflow.md](github-workflow.md)) |

Lokale Migrationen: `npx wrangler d1 migrations apply camping-db --local`.

## Hilfe in der App

`/hilfe` zeigt das Nutzerhandbuch. Einzige Quelle sind [`docs/handbuch/`](handbuch/README.md) und `docs/bilder/`:

- `scripts/hilfe/handbuch-loader.mjs` wandelt die Kapitel beim Bauen in fertige Daten um (Webpack und Turbopack). Der Worker verarbeitet kein Markdown.
- Unterstützt wird nur, was das Handbuch nutzt. Anderes Markdown bricht Build und Tests mit einer Meldung ab; dann `scripts/hilfe/markdown.mjs` und `hilfe-inhalt.tsx` erweitern.
- Ein neues Kapitel gehört zusätzlich in `HILFE_KAPITEL`, ein Sprungziel in `HILFE_ZIELE` (`src/lib/hilfe/ziele.ts`). Wird eine Überschrift umbenannt, meldet der Test das tote Ziel.
- Aktuell halten: `pnpm handbuch:abgleich` zeigt, was seit dem letzten Release im Handbuch fehlt und welche Bilder veraltet sein können, mit `--pr` nur für den aktuellen Branch. Welche Dateien zu welchem Kapitel gehören, steht in `scripts/hilfe/abgleich-regeln.mjs`. Ablauf: [GitHub-Workflow](github-workflow.md#handbuch-aktuell-halten).
- Ohne Netz: Nach dem ersten Öffnen sind alle Kapitel lesbar, Bilder nur, wenn sie schon einmal geladen waren. Bilder stehen nicht im Precache (`exclude` in `next.config.mjs`), sondern im Laufzeit-Cache `hilfe-bilder`.

## Weitere Dokumentation

- [Architektur der Team-Trennung](architektur-mandanten.md)
- [GitHub-Workflow, Releases, Issues](github-workflow.md) · Änderungen: [CHANGELOG.md](../CHANGELOG.md) (aus [releases/](releases/))
- [Design-Standards](DESIGN.md) · [Mehrsprachigkeit](i18n.md) · [Glossar](glossar.md)
- [Datenbank-Migrationen](../migrations/README.md)
- [Screenshots für das Handbuch neu aufnehmen](../scripts/doku/README.md)
- Projektregeln für KI-Assistenten: [CLAUDE.md](../CLAUDE.md), `.cursor/rules/`
- [Release 2.0.0: Generalprobe und Rückfallplan](release-2.0.0.md) · alte Sitzungsprotokolle und Anleitungen: [archive/](archive/)
