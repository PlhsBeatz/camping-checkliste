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
  Release-Notizen liegen in `docs/releases/vX.Y.Z.md`. PRs möglichst mit `Closes #…`
  (Teil-PRs: `Teil von #…`) auf ein Issue mit Milestone verknüpfen. Der PR selbst bekommt nur dann einen Milestone,
  wenn er zu keinem Issue gehört – sonst steht die Änderung doppelt in der Planung.
- Vor dem Commit prüfen: `pnpm exec tsc --noEmit`, `pnpm lint` und `pnpm test`. Keine neuen Typfehler einführen.
- Smoke-Tests lokal nur gezielt: die Specs, die die Änderung betreffen
  (`pnpm exec playwright test e2e/<datei>.spec.ts`, bei Bedarf `-g "<Testname>"`). Den Gesamtlauf übernimmt
  die CI („E2E-Smoke“, gegen den gebauten Worker wie in Produktion). Ein lokaler Gesamtlauf nur, wenn die
  Änderung querschnittlich ist (Auth, `api-handler`, Layout/Shells, Offline-Sync). Achtung: `query-pages.spec.ts`
  hängt vom Projekt `chromium` ab – wer ihn auswählt, startet damit alle übrigen Specs mit.
- **Handbuch mitführen:** Wer sichtbares Verhalten ändert (neue Funktion, anderer Ablauf, umbenannter Knopf,
  entfallene Option), passt im selben PR das Kapitel in `docs/handbuch/` an – daraus entsteht die Hilfe in der App.
  Vor dem PR `pnpm handbuch:abgleich --pr` ausführen. Ist nichts anzupassen, kommt eine Zeile
  `Handbuch: nicht nötig – <Grund>` in die PR-Beschreibung. Vor einem Release: Skill `handbuch-abgleich`.
- Kleine, in sich geschlossene Änderungen; pro Aufgabe ein Branch.
- Nichts deployen und keine Migrationen mit `--remote` ausführen – das macht Andreas selbst.

## Projektüberblick

- Next.js 15 (App Router) + React 19, ausgeliefert über OpenNext auf Cloudflare Workers (Free Tier).
- Daten: D1 (`camping-db`), Fotos: R2 (`CAMPING_PHOTOS`), Echtzeit-Sync: Durable Object `PackingSyncDO`.
- Offline: Dexie (IndexedDB) + Serwist-Service-Worker; Mutationen laufen über eine Queue.
- API-Routen: `src/app/api/**/route.ts`. **Neue Routen nur mit `withAuth` + zod-Schema** aus
  `src/lib/api-handler.ts` (Auth über `requireAuth`, Rolle per `role`, feinere Rechte wie Wartung per `permission`, Body/Query per `schema`/`query`,
  500er generisch über `serverError`). Bewusste Fehler per `throw new ApiError(status, code, meldung?)` –
  Codes aus `src/lib/api-error-codes.ts`; jede Antwort trägt `{ success: false, code, error }` (#347).
  Rollen/Rechte über `userContext`, nicht über die JWT-Session. Keine direkten Rollenprüfungen (`'system_admin'`,
  `isAdminRole` …) in Routen/Komponenten – Fähigkeiten aus `src/lib/faehigkeiten.ts` (z. B. `canManageIntegrations`,
  in `withAuth` per `permission: requireFaehigkeit(…)`); Rollen-Anzeigenamen nur in `user-role-labels.ts` (#348).
  Fachliche Schemas mehrerer Routen: `src/lib/api-schemas.ts`. `parseJsonBody` nur noch für Routen ohne
  `withAuth` und für multipart-/JSON-Mischformen; `.nullish().transform(legacyNull)` nur dort, wo Alt-Clients `null` schicken.
  Alle Routen laufen über `withAuth` (#346); Ausnahmen (Login, Token-Endpunkte, Cron …) nur mit Begründung in
  `src/lib/api-routes-ohne-withauth.ts` – der Test `src/lib/__tests__/api-routes-withauth.test.ts` meldet jede andere Route.
- Datenabruf im Client: TanStack Query (`src/lib/query-client.ts`, Keys in `src/lib/query-keys.ts`).
  Listen mit Offline-Cache über `useOfflineApiQuery` (Dexie-Fallback, `setData` nach Mutationen),
  sonst `useQuery` + `fetchApiData`. Reconnect-Refetch macht Query; `refetchOnWindowFocus` bleibt aus.
  Gemeinsame Stammdaten (Urlaube, Ausrüstung, Kategorien, Tags, Mitreisende, Transportmittel,
  Campingplätze) nur über `src/hooks/use-stammdaten-queries.ts` – ein Key, eine Lade-Logik.
  Schreibzugriffe weiter über `useOptimisticMutation` (Offline-Outbox), danach `setData`/Refetch.
  `useReconnectRefetch` nur noch für die Badge-Zähler (eigener Session-Cache).
- DB-Zugriff: Fachmodule unter `src/lib/db/` (`client.ts` für `getDB`/R2, `types.ts` für gemeinsame Typen,
  dazu z. B. `vacations.ts`, `packing.ts`, `equipment.ts`, `campingplaetze.ts`, `wartung.ts`, `verbrauch.ts`).
  Kein Sammel-Barrel – direkt aus dem Fachmodul importieren; Client-Komponenten nur Typen aus `@/lib/db/types`.
  Neue Funktionen ins passende Fachmodul oder in ein neues, fachlich getrenntes.

- Texte: neue UI-Texte nur über `messages/de.json` (`useTranslations`/`getTranslations`), Datum/Zahl/Währung/
  Sortierung über `src/lib/i18n/format.ts` – kein `'de-DE'`/`toLocale…String` (#350, `docs/i18n.md`).

## Befehle

| Zweck | Befehl |
|---|---|
| Dev-Server (Turbopack; Rückfall `pnpm dev:webpack`) | `pnpm dev` |
| Typprüfung | `pnpm exec tsc --noEmit` |
| Lint | `pnpm lint` |
| Unit-Tests (Vitest, `src/**/*.test.ts`) | `pnpm test` |
| Smoke-Tests (Playwright, `e2e/`, eigene lokale D1 – Dev-DB bleibt unberührt) | `pnpm test:e2e` |
| Bundle-Analyse (Reports in `.next/analyze/`, `-- json` für JSON) | `pnpm analyze` |
| Migration lokal | `npx wrangler d1 migrations apply camping-db --local` |

## Tabu

- `.dev.vars`, `.env*` nicht lesen oder ausgeben (Secrets).
- Free-Tier-Grenzen beachten: wenig D1-Abfragen pro Request, keine schweren Berechnungen im Worker.
