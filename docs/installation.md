# Eigene Installation einrichten

Für alle, die CampCheck selbst betreiben möchten. Die App läuft auf Cloudflare Workers und kommt mit dem kostenlosen Tarif
aus. Was die App kann, steht im [Handbuch](handbuch/README.md), der laufende Betrieb unter [betrieb.md](betrieb.md).

- [Einrichtung von null an](#einrichtung-von-null-an)
- [Umgebungsvariablen und Secrets](#umgebungsvariablen-und-secrets)
- [E-Mail-Versand und Buchungsmail-Import](#e-mail-versand-und-buchungsmail-import)

Voraussetzungen: ein Cloudflare-Konto, **Node.js** (aktuelle LTS) und **pnpm** (Version in `package.json` →
`packageManager`). Repository klonen und einmal `pnpm install` ausführen.

## Einrichtung von null an

1. **Ressourcen anlegen** und die IDs in `wrangler.jsonc` eintragen:

   ```powershell
   pnpm exec wrangler d1 create camping-db
   ```

   ```powershell
   pnpm exec wrangler r2 bucket create camping-packliste-photos
   ```

2. **Schema einspielen.** Die Migrationskette baut keine leere Datenbank auf; das Skript spielt das Basisschema 2.0.0 ein und danach neuere Migrationen (bricht ab, wenn die Datenbank nicht leer ist; Details: [migrations/README.md](../migrations/README.md)):

   ```powershell
   node scripts/db-neu-aufsetzen.mjs camping-db --remote
   ```

3. **Secrets setzen**, mindestens `JWT_SECRET` (siehe [Tabelle unten](#worker-laufzeit)).
4. **Deployen**: über den Workflow „Deploy“ (Release auf `main`) oder lokal `pnpm run deploy` (`pnpm deploy` ist ein eingebauter pnpm-Befehl).
5. **Ersteinrichtung**: `/bootstrap` aufrufen und das erste Konto anlegen – es wird Inhaber des Teams „Mein Team“ (nur bei leerer Benutzertabelle möglich).
6. **Betreiber festlegen** (für weitere Teams, Module, Kontingente) und optional `/betrieb` mit Cloudflare Access schützen: [docs/betrieb.md](betrieb.md).
7. Optional: Email Routing der Domain auf den Worker leiten (Buchungsimport, Subadressierung für `+<token>` einschalten), Home Assistant anbinden ([docs/HOME_ASSISTANT.md](HOME_ASSISTANT.md)).

Eine zweite Umgebung zum Testen: [docs/staging.md](staging.md).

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
| `LOG_LEVEL` | optional | `debug` · `info` · `warn` · `error` ([docs/monitoring.md](monitoring.md)) | `info` |
| `EXPORT_R2_BATCH_LIMIT`, `REOPTIMIZE_*` | optional | Stellschrauben für Export und Foto-Nachoptimierung (Free-Tier-Grenzen) | kleine Standardwerte |

Bindings (in `wrangler.jsonc`, keine Secrets): `DB` (D1), `CAMPING_PHOTOS` (R2), `PACKING_SYNC_DO` (Durable Object), `ASSETS`.

### E-Mail-Versand und Buchungsmail-Import

**Versand** läuft über die Schnittstelle `MailTransport` (`src/lib/mail/mail-transport.ts`, `send({ to, subject, text, html })`), ausgewählt per `MAIL_TRANSPORT`:

| Wert | Stand | Variablen |
|---|---|---|
| `none` | Standard, umgesetzt – verschickt nichts (Einladungslinks werden von Hand geteilt) | – |
| `smtp` | geplant – beliebiger Anbieter über TCP-Sockets (`cloudflare:sockets`, STARTTLS) | `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `MAIL_FROM` |
| `http` | umgesetzt – HTTP-API von Brevo, Einrichtung in [docs/betrieb.md](betrieb.md#e-mail-versand-einrichten) | `MAIL_HTTP_API_KEY`, `MAIL_FROM`, `NEXT_PUBLIC_APP_URL`, optional `MAIL_HTTP_PROVIDER` |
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
| `GH_PROJECT_TOKEN` | Project-Sync und Release-Workflow ([docs/github-workflow.md](github-workflow.md)) |
