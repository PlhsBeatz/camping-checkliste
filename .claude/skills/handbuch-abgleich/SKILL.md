---
name: handbuch-abgleich
description: Handbuch der Camping-Checkliste (docs/handbuch, in der App unter /hilfe) mit den Änderungen seit dem letzten Release abgleichen – Lücken im Text ergänzen, veraltete Screenshots neu aufnehmen. Nutzen vor jedem Release oder wenn die Hilfe auf den aktuellen Stand gebracht werden soll.
---

# Handbuch vor einem Release abgleichen

Ziel: Das Handbuch beschreibt genau das, was die nächste Version kann.

## 1. Branch und Liste

- Liegt schon ein Release-Branch `release/X.Y.Z` vor, dort arbeiten. Sonst `docs/handbuch-<thema>` von aktuellem `main`.
- `git fetch --tags`, dann `pnpm handbuch:abgleich`. Die Ausgabe ist die Arbeitsliste.

## 2. Texte

Für jeden PR unter „Handbuch nicht angepasst“ und „Kapitel später geändert“:

1. `gh pr view <nr>` und den Diff lesen: Was ist für Nutzer anders? Maßgeblich ist der Code, nicht der PR-Titel.
2. Das genannte Kapitel lesen. Bei „Bereich unklar“ über die Texte in `messages/de.json` das Kapitel finden.
3. Fehlendes ergänzen, Falsches ändern, Entfallenes streichen. Rein interne Änderungen und Kleinigkeiten
   ohne Aussage im Handbuch auslassen und im Bericht mit Grund nennen.

Bezeichnungen genau wie in der App (`messages/de.json`, `docs/glossar.md`), Ton und Länge wie in den vorhandenen
Kapiteln. Nur das Markdown verwenden, das dort vorkommt – anderes bricht den Build ab. Neue Kapitel, neue
Hilfe-Knöpfe und umbenannte Überschriften: `docs/entwicklung.md`, Abschnitt „Hilfe in der App“.

## 3. Bilder

Die Liste nennt Bilder, deren Bereich sich geändert hat. Das heißt noch nicht, dass man es sieht.

1. Demo-Daten anlegen und Server starten wie in `scripts/doku/README.md` (setzt nur die lokale E2E-Datenbank zurück;
   vorher prüfen, dass Port 3100 frei ist und kein Smoke-Test läuft).
2. Die gelisteten Motive aufnehmen, dann **jedes Bild ansehen** und mit der Fassung in Git vergleichen.
3. Nur sichtbar geänderte Bilder behalten, die übrigen selbst neu aufgenommenen mit
   `git restore docs/bilder/<name>.webp` zurücksetzen. Keine `FEHLER-*.png` committen.
4. Neue Ansicht ohne Bild: Motiv in `scripts/doku/motive.mjs` ergänzen und im Kapitel einbinden.
   Nie echte Daten in die Demo-Daten übernehmen.
5. Den selbst gestarteten Server wieder beenden.

## 4. Prüfen und abschließen

- `pnpm test handbuch` (Links, Bilder, Sprungziele, Zuordnung).
- Nur `docs/handbuch`, `docs/bilder` und ggf. `scripts/doku` committen: `docs(handbuch): …`. Auf dem Release-Branch
  bleiben Version und Release-Notizen für `pnpm release:publish` liegen.
- `pnpm handbuch:abgleich` erneut ausführen. Bewusst nicht Geändertes bleibt gelistet, das ist in Ordnung.
- Bericht: ergänzte Abschnitte, neue Bilder, bewusst Ausgelassenes mit Grund. Release und Push nur auf Auftrag.
