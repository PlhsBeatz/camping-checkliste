# Release-Notizen

Eine Datei pro Version: `vX.Y.Z.md`. Der Inhalt wird beim Deploy 1:1 als Text des GitHub-Releases
übernommen und in der App unter *Infos zur App* angezeigt.

- Entwurf entsteht automatisch mit `pnpm release …` bzw. dem Workflow „Release vorbereiten“.
- Solange die Zeile `<!-- ENTWURF …` drin ist, schlägt die Release-Prüfung im PR fehl.
- Aufbau wie bisher: Überschrift mit Emoji, kurze Einleitung, `### Neu` / `### Geändert` / `### Behoben`,
  Technisches in `<details>`. **Kein** *Full Changelog*-Link am Ende – das Repository ist privat.

Ablauf: siehe [`docs/github-workflow.md`](../github-workflow.md#versionen-planen-und-veröffentlichen).
