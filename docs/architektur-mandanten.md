# Architektur: Trennung der Teams (Mandanten)

Seit 2.0.0 gehören alle fachlichen Daten einem **Team** (Tabelle `mandanten`, im Code „Mandant“). Diese Seite fasst die
Regeln zusammen, die jede Änderung einhalten muss. Hintergrund und Entscheidungen: [plan-2.0.0.md](plan-2.0.0.md) §3–§6;
Betrieb: [betrieb.md](betrieb.md).

**Grundsatz:** Ein Team sieht nie Daten eines anderen. Eine fremde ID verhält sich wie eine unbekannte (404). Ob es
sie in einem anderen Team gibt, verrät keine Antwort.

## Datenmodell

- `mandanten`: Name, Status (`aktiv`, `gesperrt`, `loeschung_angefordert`), Zeitzone, Sprache, Lizenz.
  `mandant_mitglieder`: Konto ↔ Team mit Rolle (`owner`/`admin`/`member`) und verknüpftem Mitreisenden je Team.
- Jede fachliche Tabelle hat `mandant_id` (Default `'mandant_bestand'` aus der Umstellung, Plan §5.1 Punkt 4).
  Kind-Tabellen führen `mandant_id` ebenfalls und übernehmen sie beim Anlegen vom Eltern-Datensatz.
- Eindeutige Namen gelten je Team (`UNIQUE(mandant_id, titel)`).
- Plattformweit ohne `mandant_id`: Konten (`users`), Betrieb (`betrieb_protokoll`), Wohnwagen-Katalog, Starter-Katalog,
  Migrationsstand.

## Anfrage: woher das Team kommt

1. Das JWT trägt das aktive Team (`mid`), keine Rolle. `requireAuth` lädt Konto + Mitgliedschaft + Team in
   **einer** Abfrage (`src/lib/db/mitgliedschaften.ts`).
2. `withAuth` (`src/lib/api-handler.ts`) gibt dem Handler `tenant` (Team-ID, Status, Zeitzone, Währung, Sprache, Module) und `userContext`
   (Rolle, Fähigkeiten, Sprache des Nutzers).
   - Ohne Mitgliedschaft: 403 `no_membership`.
   - Gesperrtes Team: 403 `tenant_locked`.
   - Ist `mid` keine Mitgliedschaft mehr, gilt die zuletzt genutzte bzw. älteste übrige.
3. **Das Team kommt nie aus Body oder Query.** Der Teamwechsel (`/api/auth/team-wechseln`) stellt ein neues JWT aus.
4. Rechte über Fähigkeiten (`src/lib/faehigkeiten.ts`, in `withAuth` per `permission`), Module per `modul`,
   Betreiber-Routen per `operator: true` (ohne Team, ohne Zugriff auf Inhalte).

## Datenschicht

- Jede Funktion in `src/lib/db/*` bekommt `mandantId` als **ersten Parameter nach `db`**. Jede Anweisung filtert danach,
  bei JOINs auf beiden Tabellen.
- Fremde Verweise (Kategorie, Urlaub, Gegenstand, Mitreisender …) prüft dieselbe Anweisung. Gehört der Verweis zu
  einem anderen Team, ist das Ergebnis `null`/`false`, und die Route antwortet 404.
- `INSERT … SELECT …, e.mandant_id FROM eltern e WHERE e.id = ? AND e.mandant_id = ?` für Kindzeilen.
- `getDB` nur in `api-handler.ts`, Crons, Worker und begründeten Ausnahmen (ESLint, `eslint/getdb-freigaben.mjs`).
- Schritt-für-Schritt-Anleitung für ein Modul: Skill `mandanten-modul` (`.claude/skills/mandanten-modul/`).

## Urlaube

Eine Funktion entscheidet über den Zugriff: `resolveUrlaubZugriff` (`src/lib/urlaub-zugriff.ts`), in Routen über
`requireUrlaubZugriff` (`src/lib/vacation-access.ts`).

- Admin/Inhaber: jeder Urlaub des Teams.
- Mitglied: nur Urlaube, an denen sein verknüpfter Mitreisender teilnimmt (lesen und packen).

Routen, Durable Object, Push und Druckansicht fragen nur dort. Ein späteres „Urlaub teilen“ erweitert diese eine Funktion.

## Außerhalb normaler Routen

| Stelle | Regel |
|---|---|
| **Durable Object** (Packlisten-Sync) | Name `<team>:<urlaub>` (`packingSyncDoName`); Verbindung nur nach `resolveUrlaubZugriff` |
| **R2** | Schlüssel `m/<team>/…` über `teamBucket`/`getTeamR2` (`src/lib/r2-team.ts`) mit Präfixprüfung; Auslieferung nur nach DB-Lookup mit `mandant_id`. Altschlüssel ohne Präfix (`cp/`, `opt/`, `booking-eml/`) sind seit dem Umzug im Dezember 2026 gesperrt (`R2_ALTSCHLUESSEL_ERLAUBT = false`); der Import alter Team-Sicherungen stellt sie um, nach einem Restore der ganzen Datenbank zieht „Dateien ins Team verschieben“ sie nach. Plattformpfade (`wwk/…` Katalog, `backups/d1/…` Sicherungen) sind für Teams nie zulässig, auch nicht über einen Datensatz |
| **Wohnwagen-Katalog** | Teamübergreifend; Teams ergänzen nur ein fehlendes Bild, ersetzen oder löschen aber keins. Das gewählte Grundriss-Bild eines Fahrzeugs ist eine Kopie im Team (`m/<team>/grundriss/<fahrzeug>/…`, `src/lib/grundriss-team.ts`); die Grundriss-Route liefert nur Katalog-Bilder oder eigene Dateien (`grundrissSchluesselZulaessig`) |
| **Crons** | Stündlich: Tageslauf je Team ab 05:00 Ortszeit, in Portionen (`tageslauf_stand`); Plattform-Aufgaben um 05:00 UTC; Backup 02:30 UTC plattformweit. Urlaubsbezogene Pushes nur an Mitglieder mit Urlaubszugriff |
| **Push** | Empfänger je Team; Texte in der Sprache des Empfängers (`sendePushJeSprache`) |
| **Buchungsmail** | Adresse je Team (`+<token>`), angenommen nur von Absendern dieses Teams |
| **Integrationen** | Tokens (Home Assistant, iCal, Webhooks) tragen `mandant_id`, Ereignisse nur aus diesem Team. `requireIntegrationAuth` prüft wie `withAuth` den Teamstatus (403 `tenant_locked`) und per `modul` das Modul (403 `module_disabled`). Webhook-URLs nur `https:` |
| **Einladungen** | Gelten 14 Tage (`EINLADUNG_GUELTIG_TAGE`) und nur für aktive Teams; ohne `ablauf` zählt `eingeladen_am` |
| **Datensicherung** | Export/Import nur des aktiven Teams; Import schreibt jede Zeile ins Team und überschreibt keine fremden Zeilen. Datei-Verweise (`r2_object_key`, `grundriss_bild_r2_key`), die das Team nicht halten darf, leert der Import; Dateien aus dem ZIP und der Export nur für zulässige Schlüssel |
| **Offline** | IndexedDB je Konto und Team (`camping-<userId>-<mandantId>`); Abmelden und Teamwechsel leeren Outbox und Caches |

## Absicherung durch Tests

| Test | Prüft |
|---|---|
| `mandanten-sql-waechter.test.ts` | Jede SQL-Anweisung unter `src/` auf einer Team-Tabelle nennt `mandant_id`; Ausnahmen mit Begründung |
| `mandanten-schema.test.ts` | Welche Tabellen `mandant_id` haben |
| `*-mandanten.test.ts` (je Modul) | Team B sieht, ändert und löscht nichts von Team A; fremde Verweise werden abgelehnt |
| `api-routes-withauth.test.ts`, `getdb-freigaben.test.ts` | Alle Routen über `withAuth`; `getDB` nur an freigegebenen Stellen |
| `e2e/isolation.spec.ts` | Jede API-Route mit `[id]` aus Team A mit IDs aus Team B → 404 (Betrieb 403), Daten von B bleiben unverändert. Eine neue Route ohne Zuordnung lässt den Test scheitern |
| `e2e/team-wechsel.spec.ts`, `betrieb.spec.ts` | Teamwechsel, gesperrte Teams, Betreiberbereich |
| `r2-team.test.ts`, `datensicherung-mandanten.test.ts`, `katalog-kopie-im-team.test.ts` | R2-Schlüsselregeln; präparierte Datei-Verweise im Import; Katalog bleibt unverändert, Fahrzeuge bekommen Kopien |
| `integration-auth-teamstatus.test.ts`, `einladung-ablauf.test.ts` | Token bei gesperrtem Team bzw. ausgeschaltetem Modul; Ablauf der Einladungen |

**Checkliste für neue Tabellen und Routen**

- [ ] Tabelle mit `mandant_id`, im SQL-Wächter eingetragen.
- [ ] Route über `withAuth`; Team aus `tenant`, nie aus der Anfrage.
- [ ] Verweise im selben Team geprüft.
- [ ] Isolationstest ergänzt; neue `[id]`-Route in `isolation.spec.ts` zugeordnet.
- [ ] Datensicherung (`backup-tabellen.test.ts`) bedacht; neue Spalten mit R2-Schlüsseln im Import prüfen.
- [ ] Dateien in R2 nur über `getTeamR2` bzw. mit `r2KeyGehoertZumTeam`/`grundrissSchluesselZulaessig` geprüft.
