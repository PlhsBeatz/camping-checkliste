# Release 2.0.0: Generalprobe, Deploy und Rückfallplan

Ablauf für #417. Die Produktion steht auf 1.8.1 (letzte Migration `0082_app_einstellungen.sql`); 2.0.0 bringt die
Migrationen `0083`–`0098`. Sie stellen die Daten auf Teams um, der Bestand wird das Team „Mein Team“.
**Alle Schritte mit `--remote` führt Andreas aus.**

Werkzeug: `scripts/generalprobe.mjs`.

**`--env staging`** wählt in `wrangler.jsonc` den Block `env.staging`: den eigenen Worker `camping-packliste-app-staging`
mit D1 `camping-db-staging` und R2 `camping-packliste-photos-staging`. Ohne `--env` gilt die Produktion (`camping-db`).
Dass Cloudflare im Dashboard auch beim Staging-Worker „Production“ anzeigt, ist davon unabhängig: Jeder Worker hat dort
seine eigene Produktiv-Umgebung, und der Staging-Worker ist schlicht ein zweiter Worker.

- `zaehlen` liest nur (SELECT) und schreibt Zeilenzahlen je Tabelle und Team als JSON, ohne Inhalte.
- `vergleich` prüft vorher/nachher.
- `leeren` setzt eine Staging- oder E2E-Datenbank zurück und verweigert jede andere.
- `sortieren` bereitet den Export zum Einspielen vor: erst alle Tabellen, dann die Daten nach Fremdschlüsseln sortiert
  (Eltern vor Kindern), danach Indizes und Trigger. Arbeitet nur mit lokalen Dateien.

## 1. Generalprobe auf Staging

Ziel: die echte Migration einmal auf einer Kopie der Produktion laufen lassen, mit Laufzeit, Zeilenzahlen und Anmeldung.

1. **Kopie der Produktion ziehen.** Daten und Schema; die Datei enthält personenbezogene Daten und gehört
   **nicht** ins Repository:

   ```powershell
   pnpm exec wrangler d1 export camping-db --remote --output C:\temp\prod-vor-2.0.sql
   ```

2. **Export sortieren, Staging leeren und die Kopie einspielen.** Danach steht Staging auf 1.8.1.

   Der Export legt die Tabellen in ihrer Entstehungsreihenfolge an und befüllt jede sofort. Nach Tabellen-Umbauten steht
   dadurch ein Kind vor seinen Eltern, z. B. `ausruestungsgegenstaende` vor `transportmittel`. D1 prüft Fremdschlüssel
   immer, auch mit `defer_foreign_keys`. Der Remote-Import bricht deshalb mit `no such table: main.transportmittel` ab.
   Werden nur die Tabellen vorgezogen, scheitert er an `FOREIGN KEY constraint failed`. Deshalb sortieren, bis jede
   einzelne Anweisung die Prüfung besteht (Warnungen zu Zyklen beachten):

   ```powershell
   node scripts/generalprobe.mjs sortieren C:\temp\prod-vor-2.0.sql C:\temp\prod-vor-2.0-sortiert.sql
   ```

   ```powershell
   node scripts/generalprobe.mjs leeren camping-db-staging --env staging --remote --ja
   ```

   ```powershell
   pnpm exec wrangler d1 execute camping-db-staging --remote --env staging --file C:\temp\prod-vor-2.0-sortiert.sql
   ```

   Schlägt der Import fehl, rollt D1 ihn vollständig zurück. Staging ist dann weiter leer, und der Befehl kann nach der
   Korrektur ohne erneutes Leeren wiederholt werden.

   Kontrolle: Die Kopie bringt den Migrationsstand der Produktion mit (Tabelle `d1_migrations`). Offen sein müssen genau
   `0083`–`0098`:

   ```powershell
   pnpm exec wrangler d1 migrations list camping-db-staging --remote --env staging
   ```

   Bis Schritt 4 läuft der Staging-Worker mit 2.0 gegen eine 1.8.1-Datenbank. Die App in dieser Zeit nicht öffnen.

3. **Zählung vorher:**

   ```powershell
   node scripts/generalprobe.mjs zaehlen camping-db-staging --env staging --remote --out C:\temp\vorher.json
   ```

4. **Migration ausführen, Laufzeit messen** (genau der Schritt, den der Deploy später in Produktion macht):

   ```powershell
   $start = Get-Date; pnpm exec wrangler d1 migrations apply camping-db-staging --remote --env staging; (Get-Date) - $start
   ```

   Die Rückfrage von wrangler mit `y` bestätigen. (Nicht `Measure-Command` nehmen, das verschluckt die Ausgabe samt Rückfrage,
   und der Befehl scheint zu hängen.)

5. **Zählung nachher und Vergleich:**

   ```powershell
   node scripts/generalprobe.mjs zaehlen camping-db-staging --env staging --remote --out C:\temp\nachher.json
   ```

   ```powershell
   node scripts/generalprobe.mjs vergleich C:\temp\vorher.json C:\temp\nachher.json
   ```

   Erwartet:
   - Alle bestehenden Tabellen haben dieselbe Zeilenzahl.
   - Neu sind `mandanten` (1), `mandant_mitglieder` (eine je Konto), `mandant_module` (10) und leere Betriebstabellen.
   - Jede Zeile hat ein gültiges Team.
   - Bei Abweichungen endet der Vergleich mit Exit-Code 1 und nennt die Tabellen.

6. **Staging mit dem Stand von `main` deployen** (Workflow „Deploy Staging“) und als Bestandsnutzer prüfen:
   - Anmeldung mit dem bisherigen Passwort; Rolle stimmt (früher System-Admin → Inhaber).
   - Urlaube, Packlisten, Ausrüstung, Campingplätze und Wartung wie in Produktion.
   - Offline: App neu laden, Flugmodus, Packliste öffnen und abhaken, wieder online → Abgleich.
   - Push: Unter *Einstellungen → Benachrichtigungen* sind die Benachrichtigungen weiter an. Den Versand prüft das erste
     Ereignis, etwa eine fällige Wartung oder ein Rastplatz in der Nähe. Staging hat keine Crons.
   - Fotos fehlen auf Staging, weil die Kopie nur die Datenbank umfasst und der R2-Bucket ein anderer ist. Das ist erwartet.
7. **Ergebnis in #417 festhalten:** Laufzeit aus Schritt 4, Ausgabe des Vergleichs, Auffälligkeiten.
8. **Kopien löschen** (`C:\temp\prod-vor-2.0.sql` und `C:\temp\prod-vor-2.0-sortiert.sql`), sobald die Probe
   abgeschlossen ist.

Danach Staging wie gewohnt weiter nutzen; neuere Migrationen spielt der Staging-Deploy ein.

**Stand 21.12.2026: Generalprobe abgeschlossen.** Migration in rund 7 s, Vergleich ohne Abweichungen, Schritte 1–8
erledigt. Ergebnis und Auffälligkeiten in #417.

## 2. Vor dem Release

- [x] Generalprobe ohne Abweichungen (oben, 21.12.2026)
- [x] Sicherheitsreview der Team-Trennung: Routen, DO, R2, Crons, Tokens, Betriebsbereich ([architektur-mandanten.md](architektur-mandanten.md)). Funde behoben in #486–#489
- [x] Auf Staging nach den Fixes: Fotos und Grundriss-Bilder werden angezeigt, Datensicherung mit Bildern (Export und Import), Grundriss-Bild aus dem Katalog am Fahrzeug übernehmen (21.12.2026)
  - Export: Einzelne Dateien können mit Cloudflare-Fehler 1102 (CPU-Limit, `HTTP 503` in `export-meta.json`) fehlen. Ein zweiter Export war vollständig.
  - Katalog: Die lokale Suche braucht dieselbe Schreibweise wie der Eintrag, Leerzeichen inklusive (z. B. „Vivo 522 K“, nicht „Vivo 522k“).
- [x] Webhook-Nachtest auf Staging (#403 / #442): „Test senden“ und ein Pack-Ereignis an einen beliebigen Webhook-Empfänger (22.12.2026)
- [ ] Release-Notizen `docs/releases/v2.0.0.md` über `pnpm release` bzw. den Workflow „Release vorbereiten“. Enthalten:
  - Betreiber setzen (Schritt 3)
  - Dateien-Umzug (Schritt 4)
  - Hinweis: Alle sollten vor dem Update online synchronisieren
  - Einladungslinks gelten 14 Tage. Offene ältere Einladungen verfallen mit dem Update und müssen neu verschickt werden
  - Webhooks: neue und geänderte Ziel-URLs nur noch mit `https://`
- [ ] Alle Geräte des Testkreises möglichst einmal online öffnen, damit keine Änderungen in einer Offline-Warteschlange liegen. Empfehlung, keine Voraussetzung:
  2.0 übernimmt beim ersten Start die bisherigen Offline-Daten samt noch nicht gesendeter Änderungen in die Datenbank
  des Teams (`camping-<userId>` → `camping-<userId>-<mandantId>`) und sendet sie danach wie gewohnt. Lehnt der Server
  eine alte Änderung ab, bleibt sie im Offline-Banner stehen und lässt sich erneut senden oder verwerfen

## 3. Deploy der Produktion

1. **Bookmark notieren**, unmittelbar vor dem Merge des Release-PR. Das ist der Rückweg:

   ```powershell
   pnpm exec wrangler d1 time-travel info camping-db
   ```

   Zusätzlich das jüngste R2-Backup (`backups/d1/…`) herunterladen ([backup.md](backup.md)).
2. **Release-PR mergen.** Der Workflow „Deploy to Cloudflare Workers“ baut, wendet `0083`–`0098` an und deployt.
   - Schlägt eine Migration fehl, wird nicht deployt.
   - Die Datenbank kann dann teilweise migriert sein: Rückfallplan (unten).
3. **Betreiber setzen** (Adresse nicht ins Repository):

   ```powershell
   npx wrangler d1 execute camping-db --remote --command "UPDATE users SET ist_betreiber = 1 WHERE email = '<adresse>'"
   ```

4. **Kurz prüfen:**
   - Anmeldung und „Mein Team“ mit allen Daten.
   - `/betrieb` erreichbar.
   - Seite *Plattform* zeigt die erwarteten Schlüssel.
5. **Zweites Team** (Schwiegereltern): unter `/betrieb` anlegen, Inhaber einladen, Onboarding durchlaufen
   ([betrieb.md](betrieb.md)). Der Gast im gemeinsamen Urlaub entfällt: Die Gastrolle ist zurückgestellt (#406).

## 4. Nach dem Release

- **Dateien ins Team verschieben** (R2, #407): als Inhaber unter *Einstellungen → Datensicherung → Dateien ins Team
  verschieben*.
  - Damit warten, bis 2.0 stabil läuft (Empfehlung: eine Woche). Nach dem Umzug findet ein Rücksprung auf 1.8.x die
    Fotos nicht mehr.
  - Danach `R2_ALTSCHLUESSEL_ERLAUBT = false` in `src/lib/r2-team.ts` (eigener PR).
- [x] **Alte Migrationsdateien archivieren** (`0001`–`0098` nach `docs/archive/migrations/`, Fixtures vor 2.0.0 und
  Tests einzelner Migrationen entfernt, [migrations/README.md](../migrations/README.md)). Erledigt am 22.12.2026, nachdem
  die Produktion `0098` angewendet hatte.

## Rückfallplan

| Lage | Vorgehen |
|---|---|
| **Migration im Deploy fehlgeschlagen** (Worker läuft noch mit 1.8.1, DB evtl. teilweise migriert) | DB per Time Travel auf den Bookmark aus Schritt 3.1 zurücksetzen. Fehler auf Staging nachstellen, beheben, neues Release |
| **2.0 läuft, aber mit schwerem Fehler** | Erst prüfen, ob ein Fix-Release reicht (Daten bleiben erhalten). Sonst: Time Travel auf den Bookmark **und** 1.8.1 deployen (unten). Alles, was seit dem Deploy geändert wurde, ist dann weg |
| **Einzelne Daten falsch, Rest in Ordnung** | Kein Rücksprung. Zeilen aus dem R2-Backup vor dem Deploy gezielt nachtragen (Import im Probelauf prüfen, [backup.md](backup.md)) |

**Rücksprung auf 1.8.1** (nur zusammen mit dem Time-Travel-Restore; 1.8.1 kennt die Team-Tabellen nicht):

```powershell
pnpm exec wrangler d1 time-travel restore camping-db --bookmark=<bookmark aus Schritt 3.1>
```

Danach den Worker auf die vorige Version zurücksetzen, ohne neuen Build. wrangler fragt nach dem Grund und zeigt die
Ziel-Version; es muss die Version von 1.8.1 sein (alternativ im Dashboard: *Worker → Deployments → Rollback*):

```powershell
pnpm exec wrangler rollback
```

Nur falls die Version von 1.8.1 nicht mehr zur Auswahl steht, lokal bauen und deployen. Dafür braucht es die
Build-Variablen wie im Workflow (`NEXT_PUBLIC_GOOGLE_MAPS_API_KEY`). Wichtig: `pnpm run deploy`, nicht `pnpm deploy`
(das ist ein eingebauter pnpm-Befehl):

```powershell
git switch --detach v1.8.1
```

```powershell
pnpm install --frozen-lockfile
```

```powershell
pnpm run deploy
```

Danach:
- Anmeldungen aus 2.0 tragen keine Rolle mehr im Token. Bei Problemen abmelden und neu anmelden.
- Die Offline-Daten von 2.0 (`camping-<userId>-<mandantId>`) bleiben auf den Geräten liegen, 1.8.1 nutzt wieder `camping-<userId>`.
- Wer nach dem Rücksprung Fotos vermisst, hat schon den R2-Umzug gemacht. Deshalb wartet der Umzug, bis 2.0 stabil läuft.
- Time Travel reicht 7 Tage zurück. Danach gibt es nur noch den Weg über ein Backup.
