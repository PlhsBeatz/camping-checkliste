# Plan 1.8.0 / 2.0.0 – Mandantenfähigkeit und Mehrsprachigkeit

Stand: 12.12.2026 · Grundlage: Issues #248, #250, #253, #254, #255, #256, Abgleich mit dem Code (`main` nach 1.7.1)
und die Entscheidungen vom 30.11., 02.12. und 12.12.2026 (#400).

## 1. Ziel und Entscheidungen

Die App soll technisch mehrere voneinander getrennte **Mandanten** in einer Installation tragen. Das wird zuerst in
einem kleinen Testkreis erprobt. Ob daraus ein öffentliches Angebot wird (Registrierung, Abrechnung, Recht), wird
erst danach entschieden.

| Thema | Entscheidung |
|---|---|
| Bereitstellung (#253) | **Variante C**: eine Installation, eine D1, Trennung über `mandant_id` |
| Mandant ↔ Haushalt | Getrennte Begriffe (§2). Fall „anderer Haushalt im gemeinsamen Urlaub“ über **Gastmitgliedschaft** (Möglichkeit A), geteilte Urlaube über Mandantengrenzen erst später – **A reicht für 2.0, entschieden 12.12.2026** |
| Anzeigename des Mandanten | **Team** (z. B. „Team wechseln“, „Gast im Team ‚Familie Müller‘“); im Code bleibt `mandant` – **entschieden 12.12.2026** |
| Gast | Zugriff über die **Teilnahme** am Urlaub, keine eigene Freigabe-Tabelle (§2.1) – **entschieden 12.12.2026** |
| Testkreis | Nur die eigene Familie (zwei Teams), in **Produktion** nach der Generalprobe auf Staging – **entschieden 12.12.2026** |
| Mehrere Mandanten je Nutzer | **In 2.0 umgesetzt** (n:m-Mitgliedschaft mit Mandanten-Wechsler) |
| Rollen | Je Mandant Gast / Mitglied / Admin / Inhaber, dazu Betreiber über der App (§3) – **bestätigt 02.12.2026** |
| Sprache | `next-intl`, 2.0 vollständig auf Deutsch aus `messages/de.json`; **Englisch in 2.1** |
| Workers Paid | Zunächst nicht. Erst mit Testkreis messen, dann entscheiden |
| KI und Google | Bleiben **optionale Module**; Nutzung je Mandant messen und begrenzen (§7) |
| E-Mail | Offene Lösung über eine Adapter-Schnittstelle; ohne Mailversand muss die App weiter funktionieren (§6) |
| Name und Domain | Später, nur bei öffentlichem Angebot |
| Releases | **1.8.0** Vorbereitung ohne Bruch · **2.0.0** Mandanten für den Testkreis · **2.1** Englisch · **2.x** öffentliches Angebot |

## 2. Begriffe

| Begriff | Bedeutung | Im Code |
|---|---|---|
| **Mandant** (Anzeige: **Team**) | Eigentümer der Daten: Ausrüstung, Kategorien, Urlaube, Einstellungen, Module, Lizenz, Kontingente | neu: `mandanten`, `mandant_id` |
| **Mitgliedschaft** | Ein Nutzer gehört mit einer Rolle zu einem Mandanten; ein Nutzer kann mehreren Mandanten angehören | neu: `mandant_mitglieder` |
| **Haushalt** | Eine Familie bzw. Personengruppe **innerhalb** eines Mandanten | vorhanden: Reisegruppe `mitreisenden_gruppe` |
| **Gast** | Mitglied mit Rolle Gast; sieht nur die Urlaube, an denen einer seiner Mitreisenden teilnimmt (§2.1) | neu: Rolle `guest` |

Die drei Fälle:

1. **Haushalt ohne eigenen Mandanten** (Schwiegereltern nutzen die App nicht selbst): Reisegruppe im eigenen Mandanten,
   wie heute. Bei Bedarf Einladung als Mitglied.
2. **Haushalt mit eigenem Mandanten, gemeinsamer Urlaub**: Die Schwiegereltern sind Inhaber ihres Mandanten und
   **Gast** in eurem. Für den gemeinsamen Urlaub packen sie in eurem Mandanten.
3. **Haushalt mit eigenem Mandanten**: eigenständige Nutzung.

Ob Gäste für einen gemeinsamen Urlaub ihre **eigene** Ausrüstung nutzen können (Möglichkeit B, „Urlaub teilen“),
wird in 2.1 entschieden. Der Code wird in 2.0 so gebaut, dass B später nur eine Stelle erweitert
(`resolveUrlaubZugriff`, §5.3).

### 2.1 Gast (entschieden 12.12.2026, #400 – **zurückgestellt am 17.12.2026**, nicht in 2.0.0)

> **Zurückgestellt:** Im gemeinsamen Urlaub ist der Gast dasselbe wie ein Mitglied mit eigenem Haushalt.
> Für den Testkreis reicht deshalb „Mitglied“ in einem separaten Haushalt. Der Gast hätte nur Ausrüstung,
> Campingplätze, Rastplätze, Transportmittel und Checklisten des Teams verborgen. Übernommen in 2.0.0: Urlaubsliste ohne
> verknüpften Mitreisenden leer, Entfernen in der Packliste nur für den eigenen Haushalt (für alle Mitglieder).
> Der Server-Entwurf (Sperre per Standard mit `gast: true`) liegt auf dem Branch `feat/gast-rechte-entwurf`, Weiterführung in #406.


| Punkt | Regel |
|---|---|
| Zugriff | Allein über die **Teilnahme**: Der Gastgeber nimmt die Mitreisenden des Gastes in den Urlaub auf. Keine Tabelle `urlaub_freigaben`, keine Rechte je Freigabe |
| Mitreisende | Der **Gastgeber** legt im eigenen Team einen Haushalt für die Gäste an und lädt den Gast mit Verknüpfung auf dessen Mitreisenden ein (wie Einladungen heute) |
| Im Urlaub | Wie ein Mitglied mit Teilnahme heute: Reiseplan, Stationen, Wetter lesen; für den eigenen Haushalt packen; pauschale Einträge zuordnen (mit `can_edit_pauschal_entries`); Vorgemerkt bei eigenen Kindern freigeben. Den Urlaub selbst nicht bearbeiten |
| Ausrüstung | Gäste nutzen die Ausrüstung des Gastgebers inkl. Zuordnung zu Haushalten. Sichtbar **nur in der Auswahl „Gegenstand hinzufügen“** der Packliste, keine Ausrüstungsseite. Eigene Sachen als **temporäre Einträge** |
| Entfernen | Nur Zuordnungen des eigenen Haushalts und selbst angelegte temporäre Einträge; Einträge des Gastgebers bleiben (heute darf ein Mitglied jeden Eintrag löschen) |
| Buchungen | Vollständig sichtbar: Preise, Zahlungen, Buchungsmails |
| Push | Nur zur Packliste des gemeinsamen Urlaubs. Zahlungs-, Verbrauchs-, Wartungs- und Optimierungs-Erinnerungen nur im eigenen Team |
| Nach dem Urlaub | Zugang bleibt bestehen (vergangener Urlaub lesbar); der Gastgeber kann den Gast jederzeit entfernen |
| Sonst | Nichts weiter vom Team: keine Stammdaten, Tools, Campingplätze, Rastplätze, anderen Urlaube |

Vom Mitglied unterscheidet sich der Gast damit nur durch das, was er **außerhalb** der Urlaube sieht, und durch das
eingeschränkte Entfernen – abgebildet in der Rechte-Matrix (`faehigkeiten.ts`), nicht in einer eigenen Tabelle.

## 3. Rollen

### 3.1 Vorschlag

Je Mandant (an der Mitgliedschaft, ein Nutzer kann in verschiedenen Mandanten verschiedene Rollen haben):

| Schlüssel im Code | Anzeige (de) | Heute | Darf |
|---|---|---|---|
| `guest` | **Gast** | – (neu) | Nur Urlaube mit Teilnahme; dort packen für den eigenen Haushalt (§2.1). Keine Stammdaten, Ausrüstung (außer Auswahl in der Packliste), Tools |
| `member` | **Mitglied** | `standard` | Wie heute `standard`: eigene Urlaube, Packen, feine Rechte über `mitreisende_berechtigungen` |
| `admin` | **Admin** | `admin` | Wie heute: Urlaube, Ausrüstung, Kategorien, Transportmittel, Mitreisende, Einladungen |
| `owner` | **Inhaber** | `system_admin` | Zusätzlich: Integrationen, Datensicherung/Export/Import, Mandant umbenennen, Lizenz einsehen, Mandant löschen, Mitglieder zu Admin/Inhaber machen |

Über der App (keine Mitgliedsrolle, sondern ein Merkmal des Nutzers, `users.ist_betreiber`):

| Schlüssel | Anzeige (de) | Darf |
|---|---|---|
| `operator` | **Betreiber** | Mandanten anlegen, sperren, löschen; Lizenzen und Module zuordnen; Kontingente setzen und Nutzung prüfen; plattformweite Einstellungen (Fremd-API-Schlüssel, Mailversand). **Kein** Zugriff auf Inhalte eines Mandanten – dafür braucht auch der Betreiber eine Mitgliedschaft |

### 3.2 Begründung der Namen

- **„System-Admin“ passt für keine der beiden Rollen gut.** Für die heutige Rolle ist „System“ zu groß (sie verwaltet
  nur ihren Mandanten), für die neue Rolle wäre der Name nach der Umstellung doppelt belegt – alte Doku, Daten und
  Gewohnheit meinen dann etwas anderes. Darum verschwindet der Begriff ganz.
- **Inhaber** ist das bekannte Muster aus Team-Software (Mitglied / Admin / Inhaber): technische und folgenreiche
  Dinge – Integrationen, Export, Löschen, Lizenz. Mehrere Inhaber je Mandant sind erlaubt, mindestens einer ist Pflicht.
- **Betreiber** ist eindeutig: der, der die Installation betreibt. Kein Wortstamm „Admin“, dadurch keine Verwechslung.
- Code-Schlüssel auf Englisch, Anzeige über die Übersetzungsdateien. So bleiben Schlüssel stabil, wenn 2.1 Englisch
  bringt.

Die Alternative „Hauptadmin“ wurde verworfen (zweites „Admin“-Wort neben „Admin“).

### 3.3 Umstellung

- 1.8.0: Rollenprüfungen hinter Fähigkeits-Funktionen legen (heute 57 direkte Prüfungen auf `system_admin`), z. B.
  `canManageIntegrations(ctx)`, `canManageBackups(ctx)`. Dann ist die Umbenennung in 2.0 eine Änderung an einer Stelle.
- 2.0.0: `standard`→`member`, `admin`→`admin`, `system_admin`→`owner` in `mandant_mitglieder`; Andreas zusätzlich
  `ist_betreiber = 1`. `users.role` entfällt.
- **Umgesetzt in #402:** Rollen-Schlüssel `owner`/`admin`/`member`/`guest` (`user-roles.ts`), Rolle und Mitreisender
  je Team aus `mandant_mitglieder`. Altwerte (`users.role`, seit #403 ohne Bedeutung, `einladungen.role`,
  Offline-Cache, alte JWTs) übersetzt nur `mandanten/legacy-rollen.ts`. Das JWT trägt das aktive Team (`mid`), keine
  Rolle mehr; `requireAuth` lädt Benutzer + Mitgliedschaft in **einer** Abfrage (`db/mitgliedschaften.ts`) und gibt
  `tenant` an `withAuth`-Handler. Ist `mid` keine Mitgliedschaft mehr (oder fehlt bei Alt-Tokens), gilt die älteste
  übrige; `/api/auth/me` schreibt sie ins Cookie. Ohne Mitgliedschaft 403 `no_membership`, gesperrtes Team 403
  `tenant_locked`. Bestehende Anmeldungen bleiben gültig (keine Token-Version erhöht). Der letzte Inhaber eines Teams
  kann nicht herabgestuft werden. Gast hat bis #406 keine Fähigkeiten und ist weder einlad- noch vergebbar.
- **Betreiber** setzt Andreas nach dem Deploy von Hand (gehört in die Release-Notizen von 2.0.0, Adresse dort nicht
  ins Repo schreiben):
  `npx wrangler d1 execute camping-db --remote --command "UPDATE users SET ist_betreiber = 1 WHERE email = '<adresse>'"`

## 4. Befunde aus dem Code

- **Kein Mandant im Schema.** ~65 Tabellen, alle global. `canAccessVacation` lässt Admins *alle* Urlaube sehen.
- **API-Rahmen nur teilweise genutzt:** 147 Routen, davon 10 mit `withAuth`, ~120 mit direktem `requireAuth`.
- **Durable Object** `PackingSyncDO` wird per `idFromName(vacationId)` adressiert.
- **R2** (`CAMPING_PHOTOS`): Fotos, Buchungs-E-Mails (`booking-eml/<id>.eml`), Backups ohne Mandantenpräfix.
- **Crons** (`0 5 * * *` Tageslauf, `30 2 * * *` Backup) laufen über alle Daten am Stück.
- **E-Mail** (§6.1): nur Empfang für den Buchungsimport, ohne Absenderprüfung; kein Versand.
- **KI**: OpenRouter in Buchungsanalyse, Kategorievorschlag, Platzplan-Recherche, Wohnwagen-Katalog, XOR-Bestätigung;
  Websuche und PDF-Auswertung über OpenRouter-Plugins.
- **Texte fest im Code:** mindestens ~680 deutsche Stringliterale in `.tsx` (nur mit Umlaut gezählt), ~500
  Fehlermeldungen in API-Routen, deutsche zod-Meldungen, 80× `'de-DE'`, 12× `date-fns/locale`, 19× `toLocale…String`,
  `<html lang="de">`.
- **Feste Region:** `APP_TIMEZONE = 'Europe/Berlin'`, deutsche Ländernamen in der DB (Migration 0077), ADAC-Export, Euro.
- **Migrationen:** doppelte Nummern (0002, 0026), lose `add_tags_system.sql`, `schema.sql`/`data.sql`/`backup.sql`
  im Root, README verweist auf veraltetes `schema.sql` (#248).

## 5. Architektur

### 5.1 Datenmodell

```sql
mandanten (id, name, zeitzone DEFAULT 'Europe/Berlin', waehrung DEFAULT 'EUR', sprache DEFAULT 'de',
           lizenz TEXT, lizenz_bis TEXT,
           status CHECK (status IN ('aktiv','gesperrt','loeschung_angefordert')), erstellt_am, geloescht_am)
mandant_mitglieder (user_id, mandant_id, rolle CHECK (rolle IN ('guest','member','admin','owner')),
                    mitreisender_id, erstellt_am, PRIMARY KEY (user_id, mandant_id))
mandant_module (mandant_id, modul, aktiv, PRIMARY KEY (mandant_id, modul))                    -- #255
api_nutzung (mandant_id, anbieter, modul, monat, aufrufe, tokens_ein, tokens_aus, kosten_mikro_usd,
             PRIMARY KEY (mandant_id, anbieter, modul, monat))                                -- §7
api_kontingente (mandant_id, modul, monat_limit_aufrufe, monat_limit_kosten_mikro_usd)
betrieb_protokoll (id, user_id, aktion, mandant_id, details_json, zeitpunkt)                  -- §8
```

- **`mandant_id TEXT NOT NULL` an jeder fachlichen Tabelle**, auch an Kindtabellen. Indizes `(mandant_id, …)`,
  eindeutige Indizes um `mandant_id` erweitern.
- **Mitreisender je Mitgliedschaft:** `users.mitreisender_id` wandert nach `mandant_mitglieder`, denn derselbe Mensch
  ist in jedem Mandanten ein eigener Mitreisender.
- `users`: ohne `role`; neu `ist_betreiber`, `email_verifiziert_am`, `sprache`, `geloescht_am`.
- **Global bleiben:** `wohnwagen_katalog`, `login_attempts`, Routen-/Polyline-Caches, `ai_call_cache` nur für
  nicht personenbezogene Recherchen.
- Datenübernahme in einer Migration (Probe auf Staging mit Prod-Kopie): Mandant „Familie …“ anlegen, alle Zeilen
  zuordnen, Rollen wie in §3.3 übertragen.

**Umsetzung in Schritten (Vorgehen A, entschieden 12.12.2026):**

1. **#401** (`0083_mandanten_datenmodell.sql`): `mandanten`, `mandant_mitglieder`, neue Spalten an `users`;
   Bestands-Team `mandant_bestand` („Mein Team“); `mandant_id` an 59 Tabellen mit **Default = Bestands-Team**, damit
   der laufende Code unverändert weiterschreibt. Mitgliedschaften aus `users`, bis #402 per Trigger synchron.
   Ohne Fremdschlüssel auf `mandanten` (SQLite erlaubt `ADD COLUMN … REFERENCES` nur mit Default NULL).
2. **#402** (`0084_mandanten_rollen.sql`): Rollen und JWT auf `mandant_mitglieder` umstellen, Trigger entfernen
   (Details §3.3). Urlaubszugriff (`resolveUrlaubZugriff`) prüft zusätzlich `urlaube.mandant_id`.
3. **#403** je Fachmodul: Code setzt und filtert `mandant_id`; im selben PR eindeutige Schlüssel je Team
   (Upsert-Ziele wie `app_einstellungen.schluessel`, `attention_snooze.item_key`, `smart_vorschlaege (kind, fingerprint)`;
   fest eingebaute `UNIQUE` in `hauptkategorien.titel`, `packlisten_vorlagen.titel`, `verbrauch_medien.schluessel`
   per Tabellen-Neuaufbau, Default bleibt auch dort – siehe Punkt 4). Danach `mitreisende.user_id`/`users.mitreisender_id`/`users.role`
   streichen. Muster und Wächter mit dem ersten Modul (Checklisten).
   **Altspalten (entschieden 16.12.2026, Weg B):** `users.role`, `users.mitreisender_id` und `mitreisende.user_id`
   bleiben in der Datenbank, der Code liest und schreibt sie nicht mehr (Wächter `altspalten-waechter.test.ts`).
   Entfernen bräuchte einen Neuaufbau von `users` und `mitreisende` (UNIQUE/CHECK/FK, viele CASCADE-Kinder) –
   das Risiko aus Punkt 4. Das Basisschema (#356) behält sie, weil es der Produktion gleichen muss; gestrichen
   werden sie erst mit einem eigenen Neuaufbau (nach 2.0.0, nicht geplant). Nur Backups aus 1.x (ohne
   `mandant_mitglieder`) werten sie noch aus. Folge für einen Rücksprung auf 1.8.x: Rollen und Verknüpfungen
   stehen dort auf dem Stand vor diesem Deploy, neue Konten haben `standard` – nur mit Rollen-Korrektur von Hand.
4. **Default bleibt (entschieden 12.12.2026 in #403):** Kein Neuaufbau aller 59 Tabellen nur für den Default – in
   SQLite/D1 löscht `DROP TABLE` bei aktiven Fremdschlüsseln die Kinder per `ON DELETE CASCADE` mit (49 solche
   Verweise), ein Fehler in der Reihenfolge kostet Produktionsdaten. Stattdessen sichert der SQL-Wächter
   (`mandanten-sql-waechter.test.ts`) ab: Jede Anweisung auf einer umgestellten Tabelle muss `mandant_id` nennen.
   Auch die neu aufgebauten Tabellen behalten den Default vorerst (entschieden 13.12.2026 mit `verbrauch_medien`,
   0085): Der Backup-Import schreibt nur die Spalten aus dem Backup, ein 1.x-Backup kennt `mandant_id` nicht.
   Fällt der Default, muss der Import `mandant_id` selbst setzen.
   **Neuaufbau mit CASCADE-Kindern:** D1 führt Migrationen in einer Transaktion aus, `PRAGMA foreign_keys=OFF`
   wirkt dort nicht. Kinder vorher in eine Sicherungstabelle kopieren und nach dem Umbenennen zurückspielen
   (Muster: 0085, Test `migration-0085-verbrauch-medien.test.ts`, `schemaDb({ bis })`).
5. **Regel:** Kein zweites Team, bevor der Wächter alle Tabellen mit `mandant_id` abdeckt – ein vergessenes
   `INSERT` landete sonst unbemerkt beim Bestands-Team. Prüfung vor #417.

### 5.2 Erzwungene Trennung

- `withAuth` liefert `tenant: { mandantId, rolle, module, zeitzone, sprache }` aus JWT (`mid`) und **einer** Abfrage.
  Der aktive Mandant kommt nie aus Body/Query; der Wechsler stellt ein neues JWT aus.
- Alle Funktionen in `src/lib/db/*` bekommen `mandantId` als ersten Pflichtparameter (nach `db`); jede Abfrage
  filtert danach, auch auf Kind-Tabellen. Fremde ID verhält sich wie unbekannte → 404. Kind-Zeilen übernehmen
  `mandant_id` beim Anlegen vom Eltern-Datensatz (`INSERT … SELECT … FROM eltern WHERE id = ? AND mandant_id = ?`).
- Vitest-Wächter (`mandanten-sql-waechter.test.ts`) prüft alle SQL-Strings unter `src/` auf umgestellten Tabellen auf
  `mandant_id`; die Tabellenliste wächst je Modul-PR. ESLint erlaubt `getDB` nur in `api-handler.ts`, Crons und Worker.
                                                        **Umgesetzt in #404:** `no-restricted-imports` auf `getDB`, Freigaben mit Begründung in `eslint/getdb-freigaben.mjs`
                                                        (Auth-Helfer, Routen ohne `withAuth`, Cron, Hintergrund-Erfassung); `getdb-freigaben.test.ts` hält die Liste knapp.
- Isolations-E2E: zwei Mandanten plus ein Gast; alle ID-Routen von A aus B und als Gast → 404, außer Urlauben mit Teilnahme.

### 5.3 Zugriff auf Urlaube

Eine einzige Funktion `resolveUrlaubZugriff(db, tenant, urlaubId)` liefert Eigentümer-Mandant und Rechte
(Mitglied/Admin wie heute, Gast über die Teilnahme seiner Mitreisenden, §2.1). Routen, Durable Object, Push und Druckansicht nutzen nur sie.
Ein späteres „Urlaub teilen“ (Möglichkeit B) erweitert diese Funktion statt ~150 Routen.

### 5.4 Außerhalb normaler Routen

| Stelle | Umsetzung |
|---|---|
| Durable Object | `idFromName(\`${mandantId}:${urlaubId}\`)` des Eigentümers (`packingSyncDoName`, umgesetzt #407); Zugriff über `resolveUrlaubZugriff`; der Webhook-Debounce merkt sich das Team im geplanten Eintrag |
| R2 | Neue Schlüssel `m/<mandantId>/…` (`src/lib/r2-team.ts`); Auslieferung nur über DB-Lookup mit `mandant_id`, Zugriff über `getTeamR2` mit Präfixprüfung. Bestandsdateien zieht jedes Team einmalig über „Dateien ins Team verschieben“ (Datensicherung, `/api/admin/r2-umzug`) um; Staging und Produktion sind umgezogen, `R2_ALTSCHLUESSEL_ERLAUBT` ist seitdem `false`. Teamübergreifend ohne Präfix: `wwk/…` (Wohnwagen-Katalog), `backups/d1/…` (#407). Für Teams nie zulässig; Altschlüssel nur mit `cp/`, `opt/`, `booking-eml/` (Sicherheitsreview #417) |
| Crons | Je Mandant in Portionen (Cursor in D1), Kalendertag aus `mandanten.zeitzone`; Backup bleibt plattformweit. Umgesetzt (#408): Cron stündlich (`0 * * * *`), je Aufruf bis zu 2 Teams ab 05:00 Ortszeit, Stand in `tageslauf_stand`; `worker.ts` startet die Route nur, wenn ein Team dran ist. Plattform-Aufgaben (Platzplan-Suche, Datenprüfung, iCal, Feedback) im Aufruf um 05:00 UTC. Urlaubsbezogene Pushes nur an Mitglieder mit Urlaubszugriff |
| Datensicherung (Einstellungen) | Nur das aktive Team, für Inhaber: Export ohne Konten, Mitgliedschaften und Einladungen; Import schreibt jede Zeile ins Team, überschreibt keine Zeilen anderer Teams, Verweise und R2-Dateien nur innerhalb des Teams (entschieden 17.12.2026, #407). Plattformweite Wiederherstellung folgt mit dem Betreiber (#410) |
| Buchungsimport per Mail | Adresse je Mandant (§6.3) |
| Integrationen (HA, iCal, Webhooks) | Tokens tragen `mandant_id` |
| Offline (Dexie/Serwist) | DB-Name `camping-<userId>-<mandantId>`; Abmelden und Mandantenwechsel leeren Outbox und Caches |

## 6. E-Mail

### 6.1 Heutiger Stand

| Richtung | Wofür | Wie |
|---|---|---|
| **Empfang** | Buchungsimport: weitergeleitete Buchungsbestätigungen | Cloudflare Email Routing → `email()`-Handler in `worker.ts` → `booking-email-ingest.ts`: Text in `booking_import_pending`, Original-Mail in R2. **Eine** Adresse, **keine Absenderprüfung** – wer die Adresse kennt, kann Einträge erzeugen und damit auch KI-Kosten auslösen |
| **Versand** | – | Gibt es nicht. Einladungen erzeugen einen Link, der von Hand geteilt wird; „Passwort vergessen“ verweist an einen Admin; Benachrichtigungen laufen über Web-Push |
| Gmail-Suche | Öffnet Gmail im Browser mit einer Suchanfrage | Nur ein Link, keine Gmail-API |

### 6.2 Versand: offene Lösung

Schnittstelle `MailTransport` mit `send({ to, subject, text, html })`, Auswahl per Umgebungsvariable `MAIL_TRANSPORT`:

| Adapter | Eigenschaft |
|---|---|
| `none` (Standard) | Kein Versand. Die App zeigt Links zum Teilen an wie heute. Reicht für den Testkreis |
| `smtp` | Beliebiger SMTP-Anbieter oder eigenes Postfach, über TCP-Sockets aus dem Worker (z. B. Bibliothek `worker-mailer`). Am offensten |
| `http` | API-Anbieter (z. B. Brevo mit EU-Sitz, Postmark, Resend) über ein kleines Adapter-Modul je Anbieter |
| `cloudflare` | Cloudflare-eigener Versand (Verfügbarkeit und Preis zum Zeitpunkt der Umsetzung prüfen) |

Mail-Vorlagen kommen aus den Übersetzungsdateien. Mailversand wird erst für ein öffentliches Angebot Pflicht
(Registrierung, Passwort vergessen); für 2.0 genügt `none` plus Einladungslinks.

### 6.3 Empfang je Mandant

Adresse `buchung+<token>@<domain>` (Subadressierung bzw. Catch-All in Email Routing), Token je Mandant in D1;
zusätzlich Liste erlaubter Absender je Mandant. Unbekannte Tokens oder Absender werden verworfen.

Umgesetzt (#409): Token in `mandanten.buchungsmail_token` (beim ersten Öffnen der Integrations-Einstellungen erzeugt, erneuerbar), Basisadresse aus der Worker-Variable `BUCHUNGSMAIL_ADRESSE`. Mit Token gelten nur die Absenderregeln dieses Teams; verworfene Mails zählen dort. Mails an die alte Adresse ohne Token ordnet der Empfang weiter über den Absender zu (Übergang). In Cloudflare Email Routing muss die Subadressierung eingeschaltet sein.

## 7. Kosten für KI und Google

### 7.1 Möglichkeiten

| Möglichkeit | Bewertung |
|---|---|
| **Messen je Mandant** | Pflicht, Grundlage für alles andere. OpenRouter liefert Token und Kosten je Aufruf mit; Google-Aufrufe je SKU zählen und mit der Preisliste bewerten. Ein `INSERT … ON CONFLICT DO UPDATE` je Aufruf in `api_nutzung` |
| **Monatliche Kontingente** | Einfach, planbar, keine Abrechnungstechnik. Betreiber setzt je Mandant und Modul ein Limit; bei Überschreitung 429 mit verständlicher Meldung. **Empfehlung für 2.0** |
| **Abrechnung nach Verbrauch** | Für Cent-Beträge ungeeignet: Zahlungsgebühren und Umsatzsteuer übersteigen den Betrag. Wenn überhaupt, dann Kontingente in Lizenzstufen oder Guthabenpakete |
| **Eigener Schlüssel (BYOK) für OpenRouter** | Ein Schlüssel öffnet OpenAI, Gemini, Claude und viele weitere Modelle. Kosten und Vertragsverhältnis liegen beim Mandanten, das vereinfacht auch den Datenschutz. Schlüssel verschlüsselt in D1 (AES-GCM, Schlüssel aus Secret). **Empfehlung als zweite Stufe** |
| **Anbieterunabhängig** (OpenAI-kompatible Schnittstelle: Basis-URL + Schlüssel + Modell; deckt OpenAI, Gemini, Mistral, lokale Modelle über Ollama u. a. ab) | Technisch machbar, aber: Websuche (Platzplan, Wohnwagen-Katalog) und PDF-Auswertung (Buchungsimport) sind heute OpenRouter-Plugins und fehlen dann; Prompts sind auf bestimmte Modelle abgestimmt, Ergebnisqualität schwankt. Nur sinnvoll mit Fähigkeitsprüfung je Funktion („ohne Websuche nicht verfügbar“). Später, wenn Nachfrage besteht |
| **Google BYOK** | Nicht empfohlen: Der Maps-Schlüssel steht im Browser und muss auf eure Domain beschränkt werden – für Laien kaum einzurichten. Stattdessen Google sparsam halten (Caching, Feldmasken bei Places) und die monatlichen Freikontingente je SKU nutzen; langfristig Kartenanzeige ohne Google (MapLibre mit freien Kacheln) prüfen |

### 7.2 Stufen

1. **2.0:** Module mit Fremd-API je Mandant standardmäßig aus; Messen; Kontingente durch den Betreiber.
2. **2.x:** BYOK für OpenRouter in den Inhaber-Einstellungen; mit eigenem Schlüssel gilt kein Kontingent.
3. **Öffentlich:** Kontingente als Teil der Lizenzstufen.

## 8. Zentrale Verwaltung (Betrieb)

| Möglichkeit | Vorteile | Nachteile |
|---|---|---|
| **In der App** (`/betrieb`, `/api/betrieb/**`) | Ein Deploy, gleiche Komponenten, gleiche D1, keine zweite Codebasis | Fehler in der App können Betreiberfunktionen gefährden; Code wird ausgeliefert |
| **Eigener Worker** an derselben D1/R2 | Strenge Trennung, Betreiber-Login gar nicht in der öffentlichen App | Zweites Projekt, Schema-Abhängigkeit, doppelter Deploy |
| **Fremdwerkzeuge** (D1-Konsole, Zahlungsanbieter-Dashboard) | Kein Bauaufwand | Kein Überblick über Mandanten, Lizenzen, Module |

**Empfehlung:** In der App, aber abgeschottet:

- Eigener Bereich `/betrieb` mit eigener `PageShell`-Navigation, eigene Option `withAuth({ operator: true })`, keine
  Mandantendaten in diesen Routen.
- Zusätzlich **Cloudflare Access** (Zero Trust, kostenlos für kleine Teams) vor `/betrieb*` und `/api/betrieb*`:
  zweiter Faktor, ohne selbst 2FA zu bauen.
- Jede Betreiber-Aktion ins `betrieb_protokoll`.
- Routen und Fachlogik so schneiden (`src/lib/betrieb/*`), dass ein späterer Umzug in einen eigenen Worker möglich bleibt.
- Zahlungen später **nicht selbst bauen**: Ein Zahlungsanbieter als „Merchant of Record“ (z. B. Paddle, Lemon Squeezy)
  übernimmt die EU-Umsatzsteuer; sein Webhook setzt `mandanten.lizenz` und `lizenz_bis`. Die App bleibt die
  Quelle der Wahrheit für Lizenz und Module.

Inhalt von `/betrieb` in 2.0: Mandanten (anlegen, umbenennen, sperren, löschen), Inhaber einladen, Lizenz und Module
zuordnen, Kontingente setzen, Nutzung je Mandant/Monat, Protokoll.

Umgesetzt (#410): Teams anlegen (mit Standard-Haushalt), umbenennen, sperren; Lizenz und `lizenz_bis`; Inhaber per
Einladungslink (Einladung mit `als_inhaber`, Annahme vergibt „Inhaber“); Löschen mit 30 Tagen Frist (Status
`loeschung_angefordert`, sofort gesperrt, zurücknehmbar), das endgültige Löschen aller Team-Zeilen und der Dateien
unter `m/<team>/` übernimmt der Plattform-Lauf um 05:00 UTC. Übersicht je Team: Mitglieder, letzte Aktivität
(`mandanten.zuletzt_aktiv`, höchstens ein Schreibzugriff je Team und Tag in `requireAuth`), Speicher auf Knopfdruck.
Seite „Plattform“: Fremd-API-Schlüssel und Mailversand bleiben Secrets/Variablen des Workers; angezeigt wird nur, ob
sie eingerichtet sind. Ein Betreiber ohne Team meldet sich an (Sitzung ohne Team) und landet direkt in `/betrieb`.
**Module (#255, umgesetzt):** Kern (Packliste, Urlaube, Ausrüstung, Campingplätze) immer an; zuschaltbar sind
Rastplätze, Sonnen-Ausrichtung, Checklisten, Wartung, Verbrauch, Optimierungen, Smart-Vorschläge, Buchungsimport,
KI-Recherche und Google-Dienste (Katalog `src/lib/module.ts`). Der Inhaber schaltet unter `/einstellungen/module`,
der Betreiber sperrt je Team und setzt Monatskontingente (Aufrufe bzw. Kosten) für die Module mit Fremd-API.
Durchsetzung: Routen über `withAuth({ modul })` (403 `module_disabled`), Fremd-API-Aufrufe in `googleFetch`/`chatJson`
über `pruefeFremdApi` (zusätzlich 429 `quota_exceeded`), Tageslauf und Plattform-Crons nur für Teams mit Modul,
Client blendet Menü, Heute-Kacheln und Einstiege aus (`useModulAktiv`, `ModulGate`). Ein Modul mit Fremd-API wirkt nur,
wenn der Plattform-Schlüssel gesetzt ist. Bestehende Teams behalten per Migration 0096 alle Module, neue Teams starten
ohne. Nutzung aller Teams im Monat: `/betrieb/nutzung`; Änderungen landen als `module_geaendert` im Protokoll.

## 9. Mehrsprachigkeit

1. `next-intl` ohne Sprachpräfix in der URL; Sprache aus Nutzer → Mandant → Cookie → `Accept-Language` → `de`;
   `<html lang>` dynamisch.
2. `messages/de.json` mit Namensräumen je Bereich; Typsicherheit über `next-intl`-`AppConfig`; Glossar der Fachbegriffe.
3. Format-Helfer `src/lib/i18n/format.ts` ersetzen `'de-DE'`, `date-fns/locale` und `toLocale…String`.
4. API-Fehler mit Code (`ApiError(status, code)`), zod-Meldungen über eine Fehler-Map.
5. Serverseitige Texte (Push, Mail, iCal, Druck, KI-Prompts) in der Sprache des Empfängers.
6. ESLint `no-literal-string` zunächst `warn`, je fertigem Bereich `error`.
7. Länder als ISO-Codes speichern, Anzeige übersetzt.

Bereichsweise Migration, je ein PR. **Englisch (`messages/en.json`, Sprachwahl) in 2.1.**

## 10. Die bestehenden Issues

| Issue | Anpassung |
|---|---|
| **#253** | Entscheidung C festhalten, als Epic führen, in die Issues aus §11 aufteilen |
| **#248** | In 1.8.0 aufräumen; konsolidiertes Basisschema erst nach der Mandanten-Migration (2.0.0). `backup.sql`/`data.sql` vorher prüfen: Enthalten sie Echtdaten, löschen statt archivieren und die Git-Historie bewerten |
| **#250** | In 1.8.0 aufräumen; in 2.0.0 Betreiber-README, `docs/architektur-mandanten.md`, i18n-Leitfaden, CHANGELOG |
| **#254** | Nach dem Testkreis (2.x). Für den Testkreis reicht eine kurze Datenschutzinfo; KI-Buchungsimport ist Opt-in-Modul |
| **#255** | Module je Mandant (`mandant_module`) + Sperre durch den Betreiber; Durchsetzung zentral in `withAuth({ modul })` |
| **#256** | Bei Anlage eines Mandanten; mit Detailgrad-Auswahl (§12.1) |

## 11. Umsetzungsplan

### Milestone 1.8.0 – Vorbereitung (kein Bruch, normal auslieferbar)

Auf GitHub angelegt am 02.12.2026: #248, #250, #346 (withAuth), #347 (Fehlercodes), #348 (Fähigkeits-Funktionen),
#349 (`resolveUrlaubZugriff`), #350 (i18n), #351 (Offline je Nutzer), #352 (Nutzungsmessung), #353 (`MailTransport`).

1. **#248** Migrationen aufräumen (doppelte Nummern dokumentieren, lose Dateien entfernen, README korrigieren)
2. **#250** Root-Markdown archivieren, README-Grundgerüst
3. **Alle API-Routen auf `withAuth`**, bereichsweise PRs; öffentliche Routen (Login, Einladung, iCal, Health, Cron)
   bewusst ausnehmen und dokumentieren
4. **API-Fehlercodes** (`ApiError(status, code)`) im selben Zug
5. **Fähigkeits-Funktionen statt Rollenprüfungen** (57 Stellen mit `system_admin`, dazu `isAdminRole`)
6. **`resolveUrlaubZugriff`** einführen und überall nutzen (Routen, Durable Object, Push, Druck)
7. **i18n-Infrastruktur**: `next-intl`, `messages/de.json`, Format-Helfer, ESLint-Regel als `warn`; erste Bereiche
   (Navigation, Shells, Heute)
8. **Offline-Daten je Nutzer** (Dexie-Name, Leeren beim Abmelden)
9. **Nutzungsmessung** der Fremd-APIs (noch ohne Mandant, Tabelle mit `mandant_id` NULL vorbereitet)
10. **`MailTransport`-Schnittstelle** mit Adapter `none`; Absenderprüfung für den Buchungsimport

### Milestone 2.0.0 – Mandanten für den Testkreis

11. Tabellen `mandanten`, `mandant_mitglieder`, Migration aller fachlichen Tabellen + Datenübernahme
12. Rollen umstellen (§3.3), JWT mit `mid` (Anmeldungen bleiben gültig, entschieden in #402)
13. Datenschicht `src/lib/db/*` mit `mandantId`-Pflichtparameter (je Fachmodul ein PR auf `feat/mandanten`)
14. Statischer SQL-Test + ESLint-Regel
15. Mandanten-Wechsler und mehrere Mitgliedschaften je Nutzer
16. ~~Gastrolle (Zugriff über Teilnahme, §2.1)~~ – zurückgestellt (#406, ohne Milestone); stattdessen Mitglied im eigenen Haushalt
17. Durable Object, R2-Präfixe, Backup/Export je Mandant
18. Crons je Mandant, Zeitzone je Mandant
19. Buchungsimport-Adresse und Integrations-Tokens je Mandant
20. Betriebsbereich `/betrieb` inkl. Cloudflare Access und Protokoll
21. **#255** Module je Mandant + Kontingente ✓
22. **#256** Onboarding: Katalog mit Detailgrad, ohne Stöbern (§12.1) ✓
23. Restliche Texte nach `messages/de.json`, ESLint-Regel auf `error`; Server-Texte über Übersetzungen –
    **#414 Teil 1:** Sprache Nutzer → Team → Cookie → `Accept-Language` (`userContext.sprache` ohne Zusatzabfrage), Push,
    Heute-Feed, iCal, Offline-Hinweise, KI-Antwortsprache. Seiten lesen die Sprache erst mit der zweiten Sprache (2.1).
    **Teil 2:** alle Fehlerantworten mit Code (Wächtertest), Client übersetzt über `apiFehlertext`.
24. Isolations-E2E-Suite (zwei Mandanten; Gast zurückgestellt) – **#416 Teil 1:** `e2e/isolation.spec.ts` ruft jede
    API-Route mit `[id]` (aus `src/app/api` gelesen) aus Team A mit IDs aus Team B auf → 404 (Betrieb 403), Schnappschuss
    aller B-Zeilen bleibt unverändert; neue Routen ohne Zuordnung lassen den Test scheitern. Dazu gesperrtes Team und
    Mitglied im eigenen Haushalt (nur Urlaube mit Teilnahme). **Teil 2:** Integrations-Token und Kalender-Abo je Team
    (Urlaubsliste, fremder Urlaub 404, iCal ohne fremde Termine), Mitglied entfernt keine Einträge anderer Haushalte
    (einzeln und als Sammelaktion 403). Buchungsmail-Empfang und Durable Object laufen im Dev-Server nicht (kein
    `email()`-Handler, kein DO) – abgedeckt durch `buchungsimport-mandanten.test.ts` und `packing-sync-team.test.ts`;
    R2-Auslieferung über die Foto-Routen in der ID-Prüfung; Teamwechsel ohne alte Daten in `team-wechsel.spec.ts` und
    `offline-db-teamwechsel-blockiert.test.ts`
25. Konsolidiertes Basisschema (Rest #248), Doku (Rest #250) – **#356:** `migrations/baseline/2.0.0.sql` aus Staging
    (Schema der Produktion + Migrationen bis `0098`, Spaltenreihenfolge der Produktion), neue Datenbanken über
    `scripts/db-neu-aufsetzen.mjs`, E2E und Unit-Tests starten dort. Die alten Migrationsdateien bleiben, bis die
    Produktion sie mit dem Release angewendet hat; danach nach `docs/archive/migrations/` (Folge-PR nach 2.0.0).
26. Generalprobe der Datenmigration auf Staging, Sicherheitsreview, Release

**Kritischer Pfad:** 3 → 5/6 → 11–13 → 17–19 → 24 → 26. i18n (7, 23) und Doku laufen parallel.

### Milestone 2.1 – Englisch und Auswertung des Testkreises

27. `messages/en.json`, Sprachwahl, Starter-Vorlagen auf Englisch
28. Auswertung Ressourcenverbrauch (Requests, CPU, D1-Zeilen) → Entscheidung Workers Paid; mit zwei Teams im Testkreis nur
    begrenzt aussagekräftig, ggf. hochrechnen
29. BYOK für OpenRouter
30. Entscheidung „Urlaub teilen“ (Möglichkeit B)

### Später (2.x, nur bei öffentlichem Angebot)

Registrierung mit Mailbestätigung, Bot-Schutz und Rate-Limit; Mailversand-Adapter `smtp`/`http`; Passwort vergessen
per Mail; Konto- und Mandantenlöschung mit Frist; **#254** Rechtliches mit Rechtsberatung; Lizenzstufen mit
Zahlungsanbieter; Name und Domain.

## 12. Ausblick: zentrale Daten und Einnahmen

### 12.1 Starter-Ausrüstung mit Detailgrad – **in 2.0, ohne Stöbern (entschieden 12.12.2026)**

Zentraler, vom Betreiber gepflegter **Katalog von Gegenstandsarten** (keine Produkte), hierarchisch:
„Abspannmaterial“ → „FixClip-Klammern“, „Haken für Dachstange“, „Haken für Wigo-Welle“. Beim Onboarding wählt man
Reiseart und **Detailgrad** (grob / mittel / fein). Importiert wird eine **Kopie** in den Mandanten, mit Verweis
`katalog_artikel_id`. Der Mandant bleibt Eigentümer und kann frei ändern.

**Umgesetzt (#256):** Katalog als `src/lib/katalog/starter-katalog.json` (Hauptkategorie → Kategorie → Gegenstandsart,
Kinder verfeinern einen Sammelposten; je Eintrag Reisearten, Detailgrad, Mitreisende, Mengenregel). Noch keine
Katalog-Tabelle – die IDs im JSON sind stabil und landen als `katalog_artikel_id` (bzw. `katalog_id` an Kategorien)
in der Kopie; eine Tabelle folgt mit dem Stöbern (§12.5). Import in einem Batch über `json_each`, wiederholbar ohne
Doppel, gleichnamige Kategorien werden mitgenutzt. Angebot einmal je Team (`mandanten.onboarding_erledigt_am`) beim
ersten Start für Inhaber/Admins, überspringbar; Bestandsteams gelten als erledigt.

Der Verweis ist die Grundlage für alle weiteren Ideen: Statistiken und Vorschläge lassen sich darüber anonym bilden,
ohne Freitexte fremder Mandanten zu lesen. Weitere sinnvolle zentrale Vorlagen: Wartungsvorlagen (Gasprüfung, TÜV),
Checklisten (Abfahrt, Ankunft), Kategorien, Mengenregeln; `wohnwagen_katalog` ist schon global.

### 12.2 „Häufig bei anderen“ – **sinnvoll, aber erst mit vielen Nutzern**

Nur über `katalog_artikel_id`, nur ab einer Mindestzahl von Mandanten (z. B. ≥ 10), in der Datenschutzerklärung
genannt, mit Opt-out. Mit einem kleinen Testkreis sind die Zahlen bedeutungslos.

### 12.3 Produktvorschläge mit Amazon-Affiliate-Links – **Zusatz, kein Geschäftsmodell**

- Provisionen im einstelligen Prozentbereich, dazu Bedingungen des Partnerprogramms (Mindestumsätze in einem
  Zeitraum, sonst Schließung des Kontos), Kennzeichnungspflicht als Werbung.
- Produktdaten (Preis, Verfügbarkeit) zu pflegen kostet Zeit; die Produkt-API gibt es erst nach Umsätzen.
- Neben einem bezahlten Abo können Affiliate-Links Vertrauen kosten („empfiehlt, was Provision bringt“).
- **Vorschlag:** Am Katalogeintrag optional kuratierte Produktbeispiele des Betreibers, klar gekennzeichnet.
  Kein Ranking nach Provision.

### 12.4 Bewertungen und Empfehlungen anderer Nutzer – **zurückstellen**

Nutzerinhalte bedeuten Moderation und Pflichten als Hosting-Dienst (Meldeweg nach dem Digital Services Act), dazu
Haftungsfragen. Erst bei echter Nutzerbasis.

### 12.5 Bereich zum Stöbern – **gut, wenn kuratiert**

Durchsuchbarer Katalog („was fehlt mir noch?“) mit Übernahme einzelner Gegenstände in die eigene Ausrüstung. Wenig
Risiko, solange nur der Betreiber Inhalte pflegt. Gute Ergänzung zu 12.1.

### 12.6 Einnahmen

Am besten passt ein **Freemium-Modell über die Module** (#255): kostenlos Packliste und Urlaube, Lizenz für Wartung,
Verbrauch, Buchungsimport, KI-Funktionen mit Kontingent und mehr Fotospeicher. Die Technik dafür (Module, Lizenz,
Kontingente) entsteht in 2.0 ohnehin. Für den Testkreis reicht eine freiwillige Unterstützung (z. B. Ko-fi oder
GitHub Sponsors) ohne Abrechnungstechnik.

## 13. Entscheidungen vom 12.12.2026 (#400)

1. **Mandant/Haushalt/Gast:** Möglichkeit A reicht für 2.0. Gastregeln in §2.1 – Zugriff über Teilnahme, packen für
   den eigenen Haushalt, Ausrüstung des Gastgebers nur in der Auswahl, eigene Sachen als temporäre Einträge, nur
   eigene Zuordnungen entfernen, Buchungsdetails vollständig sichtbar, Push nur zur Packliste, Zugang bleibt nach dem
   Urlaub. `urlaub_freigaben` entfällt. Möglichkeit B wird in 2.1 entschieden.
2. **Rollennamen:** Gast / Mitglied / Admin / Inhaber / Betreiber (02.12.2026).
3. **Anzeigename für den Mandanten:** **Team**. Verworfen: „Haushalt“ (in der Oberfläche die Reisegruppe), „Konto“
   (Benutzerkonto), „Camp“ (Nähe zu Campingplatz), „Basislager“, „Crew“, „Familienkonto“, „Bereich“.
4. **Testkreis:** Nur die eigene Familie – euer Team und das der Schwiegereltern (eigenes Team und Gast in eurem).
   2.0 läuft in **Produktion** nach der Generalprobe auf Staging (#417); eure Daten werden das erste Team.
5. **Umfang 2.0:** wie geplant, inkl. Lizenz und Kontingente (#255, #410), obwohl der Testkreis sie noch nicht braucht.
6. **Onboarding (#256):** Katalog im Zielformat ohne Stöbern – hierarchische Gegenstandsarten als JSON im Repo, je
   Eintrag Reisearten und Detailgrad, Import als Kopie mit `katalog_artikel_id`.
