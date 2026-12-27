# Betrieb einer Instanz mit mehreren Teams

Für alle, die CampCheck selbst betreiben. Grundeinrichtung (Cloudflare-Ressourcen, Secrets, Deploy):
[installation.md](installation.md#einrichtung-von-null-an). Diese Seite beschreibt, was ab 2.0.0
dazukommt: mehrere **Teams** (intern „Mandanten“), die Rolle **Betreiber** und den Bereich `/betrieb`.

## Begriffe

| Begriff | Bedeutung |
|---|---|
| **Team** | Eigentümer aller Daten: Ausrüstung, Kategorien, Urlaube, Campingplätze, Einstellungen, Module, Lizenz, Kontingente. Teams sehen sich gegenseitig nicht. |
| **Inhaber / Admin / Mitglied** | Rollen innerhalb eines Teams (`mandant_mitglieder.rolle`: `owner`/`admin`/`member`). Mindestens ein Inhaber je Team. Ein Konto kann zu mehreren Teams gehören und wechselt über den Teamwechsler. |
| **Betreiber** | Wer die Installation betreibt (`users.ist_betreiber = 1`). Verwaltet Teams, Lizenzen, Module und Kontingente – **ohne** Zugriff auf deren Inhalte; von den Mitgliedern sieht er nur E-Mail-Adresse und Rolle. Wer selbst packen will, braucht wie alle eine Mitgliedschaft in einem Team. |

Rollen und Fähigkeiten im Code: `src/lib/user-roles.ts`, `src/lib/faehigkeiten.ts`; Begriffe: [glossar.md](glossar.md).

## Betreiber festlegen

Den Betreiber gibt es nicht über die Oberfläche – er wird einmalig in der Datenbank gesetzt, nachdem das Konto
angelegt ist (z. B. über `/bootstrap` bei einer neuen Instanz):

```powershell
npx wrangler d1 execute camping-db --remote --command "UPDATE users SET ist_betreiber = 1 WHERE email = '<adresse>'"
```

Die Adresse nicht ins Repository schreiben. Ein Betreiber ohne Team landet nach der Anmeldung direkt in `/betrieb`.

## Bereich `/betrieb`

Nur für Betreiber (`withAuth({ operator: true })`, Routen unter `/api/betrieb/**`, Fachlogik in `src/lib/betrieb/`).
Jede Aktion landet im Protokoll (`betrieb_protokoll`, Seite *Protokoll*).

| Seite | Inhalt |
|---|---|
| **Teams** (`/betrieb`) | Teams anlegen (Button unten rechts, mit Standard-Haushalt), umbenennen, sperren/entsperren; Übersicht mit Mitgliederzahl, letzter Aktivität und Speicher (auf Knopfdruck). Suche nach Teamname oder E-Mail-Adresse eines Mitglieds, unabhängig von dessen Rolle |
| **Team** (`/betrieb/teams/<id>`) | Detailseite: Überblick, Mitglieder (E-Mail und Rolle), Lizenz, Module, Speicher und Verwaltung |
| Team → **Inhaber einladen** | Einladungslink, dessen Annahme die Rolle Inhaber vergibt – so bekommt ein neues Team seinen ersten Inhaber. Der Link gilt 14 Tage |
| Team → **Passwort zurücksetzen** (Schlüssel neben dem Mitglied) | Link, über den das Mitglied selbst ein neues Passwort setzt: per E-Mail oder, ohne Mailversand, zum Weitergeben. Gilt eine Stunde und nur einmal; das Protokoll nennt Konto und Weg, nicht den Link |
| Team → **Lizenz** | Lizenzstufe und `lizenz_bis`. In 2.0 nur zur Anzeige und Planung, schaltet selbst nichts frei |
| Team → **Module** | Module sperren und Monatskontingente setzen (siehe unten) |
| Team → **Löschen** | Löschung mit 30 Tagen Frist: Team ist sofort gesperrt, Rücknahme bis Fristende möglich. Danach löscht der Plattform-Lauf um 05:00 UTC alle Zeilen des Teams und seine Dateien unter `m/<team>/` |
| **Nutzung** (`/betrieb/nutzung`) | Aufrufe und Kosten der Fremd-APIs je Team und Monat |
| **Plattform** (`/betrieb/plattform`) | Welche plattformweiten Schlüssel und Einstellungen gesetzt sind (nur ja/nein, keine Werte) |
| **Protokoll** (`/betrieb/protokoll`) | Alle Betreiber-Aktionen |

Ein gesperrtes Team (oder eines in Löschung) bekommt bei jeder Anfrage 403 `tenant_locked`.

## Module, Lizenzen, Kontingente

- **Kern** (Packliste, Urlaube, Ausrüstung, Campingplätze) ist immer an.
- **Zuschaltbar** (Katalog `src/lib/module.ts`): Rastplätze, Sonnen-Ausrichtung, Checklisten, Wartung, Verbrauch,
  Optimierungen, Smart-Vorschläge, Buchungsimport, KI-Recherche, Google-Dienste. Der **Inhaber** schaltet sie unter
  *Einstellungen → Module*; der **Betreiber** kann jedes Modul je Team sperren.
- **Neue Teams starten ohne Zusatzmodule.** Teams aus der Zeit vor 2.0.0 behalten alle (Migration 0096).
- **Fremd-APIs** (Google, OpenRouter) laufen über die Schlüssel der Plattform. Ein Modul mit Fremd-API wirkt nur,
  wenn der Schlüssel gesetzt ist (siehe *Plattform*). Je Team und Modul setzt der Betreiber ein **Monatskontingent**
  (Aufrufe und/oder Kosten); darüber antwortet die API mit 429 `quota_exceeded`, ohne Grenze gilt keins.
- Durchsetzung: Routen über `withAuth({ modul })` (403 `module_disabled`), Fremd-API-Aufrufe über `pruefeFremdApi`,
  Tageslauf und Plattform-Crons nur für Teams mit Modul; der Client blendet Menüs und Einstiege aus.

## Zweiter Faktor mit Cloudflare Access (empfohlen)

Die App hat keine eigene Zwei-Faktor-Anmeldung. Für `/betrieb` empfiehlt sich **Cloudflare Access** (Zero Trust,
für kleine Teams kostenlos) als zusätzliche Hürde vor der App-Anmeldung:

1. Zero Trust → *Access* → *Applications* → *Add an application* → **Self-hosted**.
2. Domain der App mit den Pfaden **`betrieb*`** und **`api/betrieb*`** (beide eintragen).
3. Richtlinie *Allow* nur für die E-Mail-Adresse(n) des Betreibers; Anmeldemethode z. B. Einmal-Code per Mail
   oder ein Identitätsanbieter mit zweitem Faktor.

Pfadbezogene Regeln brauchen eine **eigene Domain in einer Cloudflare-Zone** (Custom Domain bzw. Route des Workers).
Auf `*.workers.dev` lässt sich Access nur für den ganzen Worker einschalten – das würde die ganze App sperren.
Ohne Access bleibt `/betrieb` durch Anmeldung und Betreiber-Flag geschützt.

## Je Team getrennt

Was die Plattform für jedes Team getrennt führt (Details: [architektur-mandanten.md](architektur-mandanten.md)):

| Bereich | Je Team |
|---|---|
| Zeitzone, Sprache | `mandanten.zeitzone`, `mandanten.sprache`; Tageslauf und Erinnerungen ab 05:00 Ortszeit des Teams |
| Buchungsimport | eigene Adresse `<basis>+<token>@…` aus `BUCHUNGSMAIL_ADRESSE` (Email Routing mit Subadressierung) |
| Dateien (R2) | Präfix `m/<team>/` |
| Datensicherung | Export/Import nur des aktiven Teams durch dessen Inhaber; das nächtliche D1-Backup (02:30 UTC) bleibt plattformweit |
| Integrationen | Tokens für Home Assistant, iCal und Webhooks gehören zu einem Team; bei gesperrtem Team liefern sie nichts |

## Plattformweite Einstellungen

Fremd-API-Schlüssel, Push (VAPID), Mailversand und Datenschutz-Kontakt sind Secrets bzw. Variablen des Workers,
nicht der Teams – Liste in [installation.md](installation.md#umgebungsvariablen-und-secrets). Geändert wird über
`wrangler secret put` bzw. `wrangler.jsonc`, nicht über die App.

## E-Mail-Versand einrichten

Mit Mailversand setzen Mitglieder ein vergessenes Passwort selbst zurück (#535). Ohne ihn verweist
„Passwort vergessen“ an den Administrator, und der Betreiber gibt Links von Hand weiter.

Angebunden ist **Brevo** (HTTP-API, kostenlos bis 300 Mails am Tag). Der Versand über Cloudflare schied aus:
Im kostenlosen Workers-Tarif erreicht er nur bestätigte eigene Adressen, freie Empfänger gibt es erst im bezahlten.

1. Konto bei Brevo anlegen, unter *Senders & Domains* die eigene Domain hinzufügen.
2. Die dort angezeigten DNS-Einträge in der Cloudflare-Zone anlegen, alle vom Typ TXT: Brevo-Code (Domain selbst),
   DKIM (`mail._domainkey`) und DMARC (`_dmarc`). Gibt es schon einen DMARC-Eintrag, diesen behalten – es darf nur
   einer existieren. Die Einträge fürs Email Routing (Buchungsimport) bleiben unverändert.
3. API-Schlüssel erzeugen und als Secret setzen: `pnpm exec wrangler secret put MAIL_HTTP_API_KEY`.
4. In `wrangler.jsonc` unter `vars` ergänzen und deployen:

   ```jsonc
   "MAIL_TRANSPORT": "http",
   "MAIL_FROM": "CampCheck <noreply@example.de>", // Adresse der bestätigten Domain
   "NEXT_PUBLIC_APP_URL": "https://camping.example.de" // Adresse der App, für den Link in der E-Mail
   ```

5. *Betrieb → Plattform* zeigt den Mailversand als eingerichtet. Mit dem eigenen Konto „Passwort vergessen“ testen.

- **IP-Sperre:** In Brevo darf „Block unknown IP addresses“ nicht eingeschaltet sein, der Worker hat keine feste IP.
- **Kein Versand trotz Einrichtung:** Im Worker-Log nach „E-Mail zum Zurücksetzen des Passworts nicht verschickt“
  suchen; der Eintrag nennt Status und Code von Brevo, nie Adresse oder Link.
- **Begrenzung:** je Stunde 3 Anforderungen pro Adresse und 10 pro IP.
- **Adresse des Links:** kommt nur aus `NEXT_PUBLIC_APP_URL`, nie aus der Anfrage. Fehlt sie, geht keine Mail hinaus.

## Backup und Wiederherstellung

| Weg | Was | Wiederherstellen |
|---|---|---|
| **D1 Time Travel** | ganze DB zu jedem Zeitpunkt der letzten 7 Tage | überschreibt die ganze DB |
| **Tägliches Backup nach R2** (Cron 02:30 UTC) | JSON-Komplettexport, 14 Tage + 6 Monatsstände | Import über Einstellungen → Datensicherung (Merge nach ID) |
| **Export in der App** | Einstellungen → Datensicherung, optional mit Fotos als ZIP | wie oben |

Fotos liegen nur in R2 und sind in den JSON-Backups nicht enthalten. Befehle und Ablauf: [docs/backup.md](backup.md).

## Überwachung und Testumgebung

- [Logging und Monitoring](monitoring.md)
- [Staging: zweite Umgebung zum Testen](staging.md)
