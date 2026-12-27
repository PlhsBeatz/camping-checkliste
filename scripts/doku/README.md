# Screenshots für das Handbuch

Erzeugt die Bilder unter `docs/bilder/` mit einer erfundenen Familie. Alles läuft lokal: eigene Datenbank
(`camping-db-e2e`, dieselbe wie bei den Smoke-Tests), gestellte Uhr, keine Aufrufe an Google oder OpenRouter. Echte Daten
sind nicht beteiligt.

1. Demo-Daten anlegen. Das setzt die lokale E2E-Datenbank zurück, die Entwicklungsdatenbank bleibt unberührt:

   ```powershell
   node scripts/doku/demo-daten.mjs
   ```

2. Server auf Port 3100 starten und laufen lassen:

   ```powershell
   node scripts/doku/server.mjs
   ```

3. In einem zweiten Terminal aufnehmen, alle oder nur Motive mit bestimmtem Namensanfang:

   ```powershell
   node scripts/doku/screenshots.mjs
   ```

   ```powershell
   node scripts/doku/screenshots.mjs heute packliste
   ```

Beim ersten Durchlauf übersetzt der Server jede Seite erst. Läuft ein Motiv dabei in die Zeitgrenze, liegt
`docs/bilder/FEHLER-<name>.png` daneben; das Motiv dann noch einmal aufnehmen und die Datei löschen.

| Datei | Inhalt |
|---|---|
| `motive.mjs` | Welche Seite, welches Gerät, welcher Zeitpunkt, welche Klicks |
| `demo-daten.mjs` | Familie, Plätze, Ausrüstung, Reisen |
| `uhr.cjs` | Stellt die Uhr des Servers und sperrt kostenpflichtige Dienste |
| `routen.json` | Straßenverlauf zwischen den erfundenen Plätzen (OSRM, © OpenStreetMap-Mitwirkende) |
| `fotos/` | CC0-Fotos, Urheber im [Handbuch](../../docs/handbuch/README.md#zu-den-bildern) |

**Bitte nie echte Namen, Adressen oder Buchungen in die Demo-Daten übernehmen.** Kartenbilder (OpenStreetMap, Esri) und
Straßennetz kommen aus dem Internet, Wetter und Rastplatz-Vorschlag sind gestellt.
