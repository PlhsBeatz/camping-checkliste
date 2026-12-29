# Logging und Monitoring

## Logger

Server- und Worker-Code loggt über [`src/lib/logger.ts`](../src/lib/logger.ts). Jede Zeile ist JSON
mit `level`, `msg`, Kontext (z. B. `route`, `handler`, `userId`) und ggf. `error` (Name, Meldung, Stack).

```ts
import { logger } from '@/lib/logger'

const log = logger.child({ route: 'POST /api/feedback' })
log.error('Speichern fehlgeschlagen', error, { userId })
```

- Mindest-Level über die Variable `LOG_LEVEL` (`debug` | `info` | `warn` | `error`, Standard `info`).
- Keine Request-Bodies, Passwörter oder Tokens loggen.
- Umgestellt sind bisher alle API-Routen und `worker.ts`. Die übrigen `console.*`-Aufrufe
  (v. a. `src/lib/db/` und Client-Komponenten) werden schrittweise umgestellt.

## Workers Logs

In `wrangler.jsonc` ist `observability` aktiv. Logs findest du im Cloudflare-Dashboard unter
**Workers & Pages → camping-packliste-app → Logs**. Dank JSON lässt sich nach Feldern filtern,
z. B. `level = error` oder `route = /api/mitreisende`.

Free-Tier: 200.000 Log-Ereignisse pro Tag, 3 Tage Aufbewahrung. Wird es knapp, in
`wrangler.jsonc` `head_sampling_rate` senken (z. B. `0.5`).

## Uptime-Check

`/api/health` ist ohne Anmeldung erreichbar und gibt nur `ok` und einen Zeitstempel zurück,
mit `check=db` zusätzlich die Build-ID (Kurz-SHA). Daran erkennt der Deploy-Workflow, ob die neue Version live ist.

| Aufruf | Prüft | Antwort bei Fehler |
|---|---|---|
| `GET /api/health` | Worker antwortet | – |
| `GET /api/health?check=db` | zusätzlich D1 (`SELECT 1`) | `503` |

Einrichtung (einmalig, von Hand): Bei einem kostenlosen Dienst (z. B. UptimeRobot oder Better Stack)
einen HTTP-Monitor auf `https://<deine-domain>/api/health?check=db` anlegen, Intervall 5 Minuten,
Alarm per Mail oder Push. Das sind rund 290 D1-Lesezugriffe am Tag – weit unter dem Free-Tier.

## Fehler-Tracking (Bewertung)

Sentry hat einen kostenlosen Plan (5.000 Fehler im Monat) und ein SDK für Cloudflare Workers
(`@sentry/cloudflare`). Für die App lohnt es sich erst, wenn die Workers Logs nicht mehr reichen:

- Pro: Fehler gruppiert, Benachrichtigungen, Stacktraces mit Source Maps, auch Browser-Fehler.
- Contra: zusätzliches Paket im Worker-Bundle (Startzeit, 3-MB-Grenze im Free-Tier), eigenes Konto,
  Daten gehen an einen Drittanbieter.

Empfehlung: zunächst Workers Logs plus Uptime-Check nutzen. Sentry später an einer Stelle
einhängen – am besten im geplanten API-Wrapper (Milestone 1.4.0), der Fehler ohnehin zentral fängt.
