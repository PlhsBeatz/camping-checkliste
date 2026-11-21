# Backups und Wiederherstellung

Zwei unabhängige Wege, die sich ergänzen:

| | D1 Time Travel | Tägliches Backup in R2 |
|---|---|---|
| Was | Zustand der ganzen DB zu jedem Zeitpunkt | JSON-Komplettexport inkl. Benutzer |
| Wie lange | 7 Tage (Free-Tier) | 14 Tage täglich + je 1 pro Monat für 6 Monate |
| Wiederherstellen | überschreibt die ganze DB | Import über die App (Merge nach ID) |
| Fotos | nein (liegen in R2) | nein (Fotos bleiben in R2 erhalten) |
| Gut für | „gestern Abend war noch alles da“ | ältere Stände, einzelne Daten zurückholen |

## Tägliches Backup nach R2

- Cron `30 2 * * *` (02:30 UTC) in `wrangler.jsonc`, Code in
  [`scheduled-r2-backup.ts`](../src/lib/data-backup/scheduled-r2-backup.ts).
- Ablage: Bucket `camping-packliste-photos`, Präfix `backups/d1/`,
  Dateiname `camping-backup-<UTC-Zeit>Z.json`.
- Inhalt: dasselbe Format wie der Komplettexport unter **Einstellungen → Datensicherung**,
  inklusive Auth-Tabellen (Passwort-Hashes, Einladungen). Die Dateien also nicht weitergeben.
- Erfolg/Fehler stehen in den Workers Logs (`job = d1-backup`, siehe [monitoring.md](monitoring.md)).

**Free-Tier:** Die DB hat derzeit ~55 Tabellen / ~5.000 Zeilen, das JSON ist ~2 MB groß. Ein Lauf
braucht 55 D1-Abfragen, 1 R2-Schreib-, 1 Listen- und höchstens 1 Löschvorgang. Kritisch ist nur die
CPU-Zeit für `JSON.stringify`. Taucht in den Logs „Exceeded CPU“ auf, das Backup tabellenweise auf
mehrere Läufe verteilen.

### Backup herunterladen

```powershell
pnpm exec wrangler r2 object list camping-packliste-photos --prefix backups/d1/ --remote
```

```powershell
pnpm exec wrangler r2 object get camping-packliste-photos/backups/d1/camping-backup-2026-11-21T02-30-00Z.json --file backup.json --remote
```

(Alternativ im Cloudflare-Dashboard unter **R2 → camping-packliste-photos → backups/d1/** herunterladen.)

### Backup einspielen

1. In der App als System-Admin **Einstellungen → Datensicherung → Import** öffnen.
2. `backup.json` wählen, zuerst **Probelauf** (dry run) und die Warnungen lesen.
3. Import ausführen. Er führt nach ID zusammen: vorhandene Zeilen werden überschrieben,
   in der DB neuere Zeilen ohne Gegenstück bleiben stehen.

Für einen vollständigen Rückbau auf genau diesen Stand ist Time Travel der bessere Weg (falls noch
innerhalb von 7 Tagen) – oder vorher in eine leere DB (z. B. Staging) importieren und vergleichen.

## D1 Time Travel

Time Travel ist bei D1 immer aktiv, es muss nichts eingeschaltet werden. Wiederherstellen
**überschreibt die ganze Datenbank** – vorher den aktuellen Stand sichern (Bookmark notieren).

```powershell
pnpm exec wrangler d1 time-travel info camping-db
```

```powershell
pnpm exec wrangler d1 time-travel info camping-db --timestamp=2026-11-20T18:00:00Z
```

```powershell
pnpm exec wrangler d1 time-travel restore camping-db --timestamp=2026-11-20T18:00:00Z
```

- `info` zeigt den aktuellen Bookmark. Ihn **vor** einem Restore notieren: Mit
  `restore camping-db --bookmark=<alter Bookmark>` lässt sich der Restore rückgängig machen.
- Zeitstempel in UTC (oder Unix-Sekunden).
- Nach dem Restore: App neu laden, Packlisten-Sync verbindet sich neu. Offline-Queues auf den Geräten
  können ältere Änderungen erneut senden – danach kurz prüfen.

### Probelauf (einmalig, offen)

Time Travel kann nur die eigene DB zurücksetzen, nicht in eine Kopie. Den Ablauf deshalb an der
Staging-DB (#251) durchspielen:

1. Staging-DB anlegen und mit einem R2-Backup befüllen (Import wie oben, gegen die Staging-App).
2. `wrangler d1 time-travel info camping-db-staging` → Bookmark notieren.
3. Testdaten in Staging ändern, ein paar Minuten warten.
4. `wrangler d1 time-travel restore camping-db-staging --bookmark=<notierter Bookmark>`.
5. Prüfen, dass die Änderung weg ist; Ergebnis und Dauer hier eintragen.
