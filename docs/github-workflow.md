# GitHub-Workflow: Project, Labels, Releases

Kurzüberblick für CampCheck (Hobby-Projekt, unregelmäßige Updates).

## Rollenverteilung – keine doppelte Buchführung

Jede Frage wird an genau **einer** Stelle beantwortet:

| Frage | Wo pflegen | Hinweis |
|-------|------------|---------|
| Kommt das, und in welche Version? | **nur Milestone** (Titel = Version, z. B. `1.4.0`) | Kein Milestone = Backlog |
| Wie weit ist die Arbeit? | **Project-Status** In Progress / In Test / Done | Todo ↔ Backlog setzt der Sync aus dem Milestone |
| Typ (Fehler/Idee), Herkunft App | Labels `bug` / `enhancement` / `feedback` | App setzt die beim Melden |
| Spiegel für die App | Labels `status:*` | **automatisch** per Action |
| Neue Issues → Project | Action **Add Issues to Project** | jedes Issue bei opened/reopened |

Project-Spalten: **Backlog → Todo → In Progress → In Test → Done**.

**Todo nicht von Hand setzen.** Die Action *Sync Project Status → Issue Labels* gleicht ab:

- offenes Issue **mit** Milestone, Status Backlog/leer → **Todo**
- offenes Issue **ohne** Milestone, Status Todo → **Backlog**

Sie läuft sofort, wenn ein Milestone gesetzt oder entfernt wird (`issues: milestoned/demilestoned`), sonst alle 6 Stunden. In Progress / In Test / Done werden nie überschrieben.

### Board-Ansicht zum Planen

Im Project die Board-Ansicht auf *Group by: Milestone* stellen (Swimlanes). Spalten = Status, Zeilen = Versionen:

- Karte in die Zeile `1.4.0` ziehen → Milestone gesetzt → Sync stellt auf Todo
- Karte innerhalb der Zeile nach rechts ziehen → Arbeitsstand
- Zeile „No milestone“ = Backlog

## In-App-Roadmap (Einstellungen → Infos zur App)

Die App liest Milestones und Issues direkt über die REST-API (Cloudflare-`GITHUB_TOKEN`, Issues read) – das Project selbst kann sie nicht lesen.

| Abschnitt | Quelle |
|-----------|--------|
| **Version X.Y.Z** (je offener Milestone, max. 4, nach Zieldatum/Version) | Issues und eigenständige PRs des Milestones; Zieldatum und Beschreibung aus dem Milestone, Fortschritt aus den angezeigten Einträgen |
| **Ohne feste Version** | offene Issues ohne Milestone mit `status:in-progress` / `status:in-test` |
| **Was ist neu** | Issues und eigenständige PRs des zuletzt geschlossenen Milestones (= letzte veröffentlichte Version) |

Status je Issue: geschlossen + Milestone offen = **Fertig** (gemergt, noch nicht live), geschlossen + Milestone geschlossen = **Veröffentlicht**, sonst nach `status:*`-Label, ohne Label **Geplant**. Den Milestone schließt der Deploy-Workflow beim Release.

**Keine Dopplungen:** Ein PR erscheint nur, wenn er im Titel und in der Beschreibung kein Issue derselben Version nennt (`roadmapEintraege` in `src/lib/github-feedback.ts`). Nie erscheinen Release-PRs, ungemergt geschlossene PRs und Technisches (`chore`, `docs`, `ci`, `test`, `refactor`, `build`, `style`). Angezeigt wird der PR-Titel ohne Präfix und Issue-Nummer, also verständlich formulieren. Status: offen = **In Arbeit**, mit Label `staging` = **In Test**, gemergt = **Fertig** bzw. **Veröffentlicht**.

**Hinweis:** Die eingebaute Project-Automation „Auto-add“ ist optional. Zuverlässig ist die Repo-Action **Add Issues to Project**.

## Labels (Spiegel)

| Project-Status | Labels am Issue |
|----------------|-----------------|
| Backlog | keine `status:*` |
| Todo | `status:todo` |
| In Progress | `status:in-progress` |
| In Test | `status:in-test` |
| Done | keine (Issue geschlossen) |

Das Label `roadmap` wird nicht mehr gebraucht („geplant“ = Milestone); der Sync entfernt es. Nach einem Backfill können `roadmap`, `status:geplant`, `status:in-arbeit` und `status:erledigt` im Repo gelöscht werden.

## Zwei Tokens – wofür und ob ein zweiter nötig ist

Es gibt **zwei getrennte Speicherorte**, auch wenn der PAT-Inhalt gleich sein könnte:

| Secret-Name | Wo liegt es? | Wofür |
|-------------|--------------|--------|
| `GITHUB_TOKEN` | Cloudflare (Worker), z. B. `wrangler secret` / `.dev.vars` | App erstellt/liest Feedback-Issues |
| `GH_PROJECT_TOKEN` | GitHub Repo → **Settings → Secrets and variables → Actions** | Sync-Workflow liest/setzt Project-Status und setzt Labels |

Dein bestehendes `GITHUB_TOKEN` (fine-grained, nur **Issues R/W**) reicht **nicht** für den Sync: der Workflow braucht zusätzlich **Projects** Read/Write und liegt in **GitHub Actions**, nicht in Cloudflare. Actions können dein Cloudflare-Secret nicht lesen.

### Warum du „Projects“ beim fine-grained Token nicht siehst

Fine-grained PATs können **user-eigene Projects** (URL etwa `github.com/users/PlhsBeatz/projects/…`) aktuell **nicht** anbinden. Die Permission „Projects“ erscheint dort nur zuverlässig bei **Organisations**-Projects – und selbst dann nicht unter Repository-Permissions wie Issues.

Für dein persönliches Board brauchst du deshalb einen **Personal access token (classic)** nur für den Sync. Das Cloudflare-`GITHUB_TOKEN` (fine-grained, Issues) bleibt unverändert für die App.

### Empfohlen: Classic-PAT nur für den Sync

1. Fine-grained-Dialog **abbrechen** (oder Token ohne Projects verwerfen).
2. GitHub → Profil → **Settings** → **Developer settings** → **Personal access tokens** → **Tokens (classic)** → **Generate new token (classic)**
3. Note z. B. `campcheck-project-sync`, Expiration nach Geschmack (z. B. 90 Tage / 1 Jahr)
4. Scopes setzen:
   - **`repo`** – Issue-Labels am privaten Repo setzen
   - **`project`** – Project-Status lesen und setzen (Sync)
5. Token erzeugen, Wert einmal kopieren
6. Im **Repo** → **Settings** → **Secrets and variables** → **Actions** → **New repository secret**  
   - Name genau: `GH_PROJECT_TOKEN`  
   - Wert: der Classic-Token  

**Wichtig:** In Actions gibt es schon einen eingebauten `github.token`. Deshalb heißt unser Secret bewusst `GH_PROJECT_TOKEN`, nicht `GITHUB_TOKEN`. Cloudflare-Secret nicht überschreiben.

### Danach noch (einmalig)

1. Repo → **Settings** → **Secrets and variables** → **Actions** → Tab **Variables** → **New repository variable**  
   - `PROJECT_NUMBER` = Zahl aus der Project-URL (`https://github.com/users/PlhsBeatz/projects/3` → `3`)
2. **Actions** → Workflow **Sync Project Status → Issue Labels** → **Run workflow** → Mode **backfill**
3. **Actions** → Workflow **Add Issues to Project** → **Run workflow** (einmaliger Backfill für alle offenen Issues)
4. Danach: jedes neue Issue wird bei Erstellung/Wiedereröffnung automatisch ins Project gelegt. Milestone→Status sofort, Status→Label manueller Sync-Backfill oder alle 6 Stunden.

**Warum Status→Label nicht sofort beim Ziehen?** GitHub Actions kennt kein Event `projects_v2_item`. **Issue→Project** und **Milestone gesetzt/entfernt** dagegen schon (`issues` opened/reopened/milestoned/demilestoned).

Probelauf ohne Änderungen: Run workflow → **Nur anzeigen** anhaken (bzw. lokal `DRY_RUN=1`).

Skript lokal testen (optional):

```bash
set GH_PROJECT_TOKEN=…
set PROJECT_NUMBER=1
set MODE=backfill
set DRY_RUN=1
node scripts/sync-project-status-labels.mjs
```

## Versionen planen und veröffentlichen

**Grundregel:** Mergen auf `main` deployt **nicht**. Live geht nur, was eine **neue Version** hat – und jede neue Version bekommt automatisch Tag + GitHub-Release.

- **Produktversion** in `package.json` und `src/lib/app-version.ts` (`APP_VERSION`) – nie von Hand ändern, das machen die Release-Skripte.
- **PATCH** = nur Fixes, **MINOR** = Features, **MAJOR** = großer Bruch. Erlaubt ist immer nur ein Schritt ab dem letzten Tag.
- **Build-ID**: kurzer Git-SHA (`NEXT_PUBLIC_APP_BUILD_ID`) – zusätzlich zur Version, Anzeige unter Einstellungen → **Infos zur App**.

### Planung: Milestone = Version

1. Pro geplanter Version einen Milestone anlegen (Issues → Milestones → New), **Titel genau die Version**, z. B. `1.4.0`; optional Zieldatum.
2. Issues dem Milestone zuweisen (oder im Board in die Swimlane ziehen). Kein Milestone = Backlog. Status Todo folgt automatisch.
3. Im Project-Board *Group by: Milestone* einstellen (siehe oben). Status-Spalten bleiben wie gehabt.
4. PRs mit `Closes #123` verknüpfen, Teil-PRs mit `Teil von #123` – dann erkennt die Release-Prüfung die geplante Version.
5. **PRs bekommen nur dann selbst einen Milestone, wenn sie zu keinem Issue gehören.** Sonst stehen Issue und PR doppelt auf der Milestone-Seite; die Release-Prüfung weist darauf hin. Ausnahme ist der Release-PR, den `pnpm release:publish` selbst zuordnet.

### Ablauf

```text
feat/… ─PR─▶ main   (CI, kein Deploy, Tracker-Issue wird aktualisiert)
fix/…  ─PR─▶ main   (dito)
                │
   pnpm release 1.4.0   oder   Actions → „Release vorbereiten“
                │
release/1.4.0 ─PR „Release 1.4.0“─▶ main
                │
   (Checks) → Build → D1-Migrationen → Deploy → Health-Check → Tag v1.4.0 + Release → Milestone zu
```

**Checks im Deploy nur bei Bedarf:** War derselbe Code schon im Release-PR grün („Checks“ und „E2E-Smoke“), geht es direkt zum Build. Wurde vor dem Ende der Tests gemergt, war ein Test rot oder der Branch nicht auf dem Stand von `main`, laufen sie im Deploy nach. Der Grund steht in der Zusammenfassung des Laufs (`scripts/release/checks-noetig.mjs`).

**Health-Check:** Nach dem Deploy fragt der Workflow bis zu zwei Minuten lang `/api/health?check=db` auf der Live-Adresse ab, bis die neue Build-ID antwortet. Klappt das nicht, ist der Lauf rot und es gibt weder Tag noch Release. Der neue Stand ist dann trotzdem schon live, es gibt keinen automatischen Rücksprung: App prüfen, danach „Re-run jobs“ oder einen Fix mergen (deployt erneut).

### Release lokal

```powershell
pnpm release:status          # Was ist live, was liegt unveröffentlicht auf main, welcher Milestone ist bereit?
pnpm release minor           # oder: patch | major | 1.4.0
#   → Branch release/1.4.0, Version angehoben, Entwurf docs/releases/v1.4.0.md
#   Notizen ausformulieren, Zeile „<!-- ENTWURF …“ entfernen
pnpm release:publish         # Commit, Push, PR „Release 1.4.0“
#   PR auf GitHub mergen → Deploy + Release laufen automatisch
git switch main ; git pull   # neue Version + Tag lokal holen
```

Abbrechen vor dem Publish: `git restore . ; git clean -fq docs/releases ; git switch main ; git branch -D release/1.4.0`

### Release über GitHub

Actions → **Release vorbereiten** → Run workflow → Ziel (`patch`/`minor`/`major`/`1.4.0`). Ergebnis ist derselbe PR; Notizen dann direkt im PR bearbeiten (Datei `docs/releases/v1.4.0.md` → Edit).

Für den Workflow wird `GH_PROJECT_TOKEN` (Classic-PAT mit `repo`) genutzt, damit die CI auf dem Release-PR startet. Fehlt er, greift `github.token` – dann unter *Settings → Actions → General* „Allow GitHub Actions to create and approve pull requests“ aktivieren.

### Leitplanken

| Wo | Was |
|----|-----|
| PR-Check **Release-Prüfung** (eigener Workflow `release-check.yml`, läuft auch bei Milestone/„Closes #…“) | Release-PR: Versionen gleich, genau ein Schritt, Tag neu, Notizen vorhanden und kein Entwurf mehr (sonst ❌). Warnung bei Patch mit neuen Features oder Versionsänderung außerhalb `release/…`. Normale PRs: Warnung, wenn weder PR noch zugehöriges Issue einen Milestone hat oder beide denselben tragen. |
| Deploy-Workflow | Version schon getaggt → kein Build. Neue Version → Deploy, Health-Check, danach Tag + Release + Milestone schließen. |
| Issue **🚀 Nicht veröffentlichte Änderungen** | Automatisch nach jedem Merge: Liste der unveröffentlichten PRs, Milestone-Fortschritt, Hinweis „Release X bereit“. Schließt sich nach dem Release. |
| Workflow **Deploy Staging** | PR mit Label `staging` (oder Run workflow) → Build, Migrationen und Deploy auf die Staging-Umgebung, URL als PR-Kommentar. Siehe [staging.md](staging.md). |

**Hotfix**: `pnpm release patch` nimmt alles mit, was auf `main` liegt. Liegen dort schon neue Features, warnt die Prüfung – dann lieber als Minor veröffentlichen. Deshalb: nur Fertiges mergen, getestet wird auf dem Branch – bei Migrationen oder Durable-Object-Änderungen auf Staging.

**Notfall-Redeploy** desselben Stands: im Actions-Lauf des Releases „Re-run jobs“ – kein neuer Build ohne Version.

### Handbuch aktuell halten

Das Handbuch (`docs/handbuch/`, in der App unter `/hilfe`) wächst mit der Entwicklung und geht mit jedem Release live.

1. **Im PR:** Wer sichtbares Verhalten ändert, passt das Kapitel im selben PR an. Fehlt das, warnt der Schritt „Handbuch-Abgleich“ in der Release-Prüfung. Er blockiert nie. Ist nichts anzupassen, reicht eine Zeile in der PR-Beschreibung: `Handbuch: nicht nötig – <Grund>`.
2. **Vor dem Release:** `pnpm release …` und der Release-PR zeigen, welche PRs seit der letzten Version ohne Handbuch-Änderung gemergt wurden und welche Bilder veraltet sein können. Jederzeit abrufbar mit `pnpm handbuch:abgleich`.
3. **Lücken schließen:** In Claude Code `/handbuch-abgleich` – vergleicht die Änderungen mit den Kapiteln, ergänzt die Texte und nimmt Screenshots neu auf. Läuft vor `pnpm release` auf einem eigenen Branch oder danach auf dem Release-Branch.

### Einmalig einrichten

1. Branch-Schutz für `main` (Settings → Branches → Add rule): *Require a pull request* + *Require status checks*: `CI / Checks`, `CI / E2E-Smoke` und `Release-Prüfung / Release-Prüfung`.
2. Milestones für die nächsten Versionen anlegen und Issues zuordnen.
3. Project-Board auf *Group by: Milestone* stellen.

## App-Seiten

| Nav | Route | Inhalt |
|-----|-------|--------|
| Infos zur App | `/einstellungen/infos` | Version, Roadmap |
| Feedback | `/einstellungen/feedback` | Melden, eigene Meldungen |

`/einstellungen/ueber` leitet auf Infos um.
