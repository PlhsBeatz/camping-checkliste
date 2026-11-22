# CLAUDE.md – Camping-Checkliste (CampCheck)

Diese Datei liest Claude Code automatisch. Die Projektregeln liegen weiterhin in den Cursor-Rules
und werden hier eingebunden – so gelten für Cursor und Claude dieselben Regeln (eine Quelle der Wahrheit).

@.cursor/rules/project-core.mdc
@.cursor/rules/d1-migrations.mdc
@.cursor/rules/ui-design.mdc
@docs/DESIGN.md

## Arbeitsweise

- Antworten, Commit-Messages und Code-Kommentare auf Deutsch (wie im bestehenden Code).
- **Nie direkt auf `main` committen oder pushen** – immer einen Branch anlegen (`fix/…`, `feat/…`, `chore/…`)
  und per PR mergen. Deployt wird nur, wenn auf `main` eine neue Version ohne Tag steht (Release-PR).
- **Version nie von Hand ändern** (`package.json`, `src/lib/app-version.ts`) – Releases laufen über
  `pnpm release …` bzw. den Workflow „Release vorbereiten“ (siehe `docs/github-workflow.md`).
  Release-Notizen liegen in `docs/releases/vX.Y.Z.md`. PRs möglichst mit `Closes #…` auf ein Issue mit Milestone verknüpfen.
- Vor dem Commit prüfen: `pnpm exec tsc --noEmit`, `pnpm lint` und `pnpm test`. Keine neuen Typfehler einführen.
- Kleine, in sich geschlossene Änderungen; pro Aufgabe ein Branch.
- Nichts deployen und keine Migrationen mit `--remote` ausführen – das macht Andreas selbst.

## Projektüberblick

- Next.js 15 (App Router) + React 19, ausgeliefert über OpenNext auf Cloudflare Workers (Free Tier).
- Daten: D1 (`camping-db`), Fotos: R2 (`CAMPING_PHOTOS`), Echtzeit-Sync: Durable Object `PackingSyncDO`.
- Offline: Dexie (IndexedDB) + Serwist-Service-Worker; Mutationen laufen über eine Queue.
- API-Routen: `src/app/api/**/route.ts`. **Neue Routen nur mit `withAuth` + zod-Schema** aus
  `src/lib/api-handler.ts` (Auth über `requireAuth`, Rolle per `role`, Body/Query per `schema`/`query`,
  500er generisch über `serverError`). Rollen/Rechte über `userContext`, nicht über die JWT-Session.
  Fachliche Schemas mehrerer Routen: `src/lib/api-schemas.ts`. Ältere Routen prüfen ihren Body per
  `parseJsonBody`; `.nullish().transform(legacyNull)` nur dort, wo Alt-Clients `null` schicken.
- DB-Zugriff: `src/lib/db.ts` (sehr groß) sowie `db-wartung.ts`, `db-verbrauch.ts`, `db-attention.ts`.
  Neue Funktionen bevorzugt in eigene, fachlich getrennte Dateien.

## Befehle

| Zweck | Befehl |
|---|---|
| Dev-Server | `pnpm dev` |
| Typprüfung | `pnpm exec tsc --noEmit` |
| Lint | `pnpm lint` |
| Unit-Tests (Vitest, `src/**/*.test.ts`) | `pnpm test` |
| Smoke-Tests (Playwright, `e2e/`, eigene lokale D1 – Dev-DB bleibt unberührt) | `pnpm test:e2e` |
| Migration lokal | `npx wrangler d1 migrations apply camping-db --local` |

## Tabu

- `.dev.vars`, `.env*` nicht lesen oder ausgeben (Secrets).
- Free-Tier-Grenzen beachten: wenig D1-Abfragen pro Request, keine schweren Berechnungen im Worker.
