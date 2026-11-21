# GitHub-Workflow: Project, Labels, Releases

Kurzüberblick für CampCheck (Hobby-Projekt, unregelmäßige Updates).

## Rollenverteilung

| Was | Wo pflegen |
|-----|------------|
| Typ (Fehler/Idee), Herkunft App | Labels `bug` / `enhancement` / `feedback` (App setzt die beim Melden) |
| Backlog vs. Roadmap, Arbeitsstand | **nur** GitHub Project-Status |
| Spiegel für die App-Roadmap | Labels `roadmap` + `status:*` – **automatisch** per Action (Zeitplan/manuell) |
| Neue Issues → Project | Action **Add Issues to Project** (jedes Issue bei opened/reopened) |

Project-Spalten: **Backlog → Todo → In Progress → In Test → Done**.

**Hinweis:** Die eingebaute Project-Automation „Auto-add“ ist optional. Zuverlässig ist die Repo-Action **Add Issues to Project**.

## Labels (Spiegel)

| Project-Status | Labels am Issue |
|----------------|-----------------|
| Backlog | keine `roadmap` / `status:*` |
| Todo | `roadmap` + `status:todo` |
| In Progress | `roadmap` + `status:in-progress` |
| In Test | `roadmap` + `status:in-test` |
| Done | Issue geschlossen; `roadmap` darf bleiben |

Alte Labels (`status:geplant`, `status:in-arbeit`, `status:erledigt`) nach dem Backfill löschen.

## Zwei Tokens – wofür und ob ein zweiter nötig ist

Es gibt **zwei getrennte Speicherorte**, auch wenn der PAT-Inhalt gleich sein könnte:

| Secret-Name | Wo liegt es? | Wofür |
|-------------|--------------|--------|
| `GITHUB_TOKEN` | Cloudflare (Worker), z. B. `wrangler secret` / `.dev.vars` | App erstellt/liest Feedback-Issues |
| `GH_PROJECT_TOKEN` | GitHub Repo → **Settings → Secrets and variables → Actions** | Sync-Workflow liest Project-Status und setzt Labels |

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
   - **`project`** – Project-Status lesen (Sync)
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
4. Danach: jedes neue Issue wird bei Erstellung/Wiedereröffnung automatisch ins Project gelegt. Status→Label: manueller Sync-Backfill oder alle 6 Stunden.

**Warum Status→Label nicht sofort beim Ziehen?** GitHub Actions kennt kein Event `projects_v2_item`. **Issue→Project** dagegen schon (`issues` opened/reopened).

Skript lokal testen (optional):

```bash
set GH_PROJECT_TOKEN=…
set PROJECT_NUMBER=1
set MODE=backfill
node scripts/sync-project-status-labels.mjs
```

## Versionen planen und veröffentlichen

**Grundregel:** Mergen auf `main` deployt **nicht**. Live geht nur, was eine **neue Version** hat – und jede neue Version bekommt automatisch Tag + GitHub-Release.

- **Produktversion** in `package.json` und `src/lib/app-version.ts` (`APP_VERSION`) – nie von Hand ändern, das machen die Release-Skripte.
- **PATCH** = nur Fixes, **MINOR** = Features, **MAJOR** = großer Bruch. Erlaubt ist immer nur ein Schritt ab dem letzten Tag.
- **Build-ID**: kurzer Git-SHA (`NEXT_PUBLIC_APP_BUILD_ID`) – zusätzlich zur Version, Anzeige unter Einstellungen → **Infos zur App**.

### Planung: Milestone = Version

1. Pro geplanter Version einen Milestone anlegen (Issues → Milestones → New), **Titel genau die Version**, z. B. `1.4.0`; optional Zieldatum.
2. Issues dem Milestone zuweisen. Kein Milestone = Backlog.
3. Im Project das Feld **Milestone** einblenden und eine Ansicht „Releases“ anlegen (Board oder Tabelle, *Group by: Milestone*). Status-Spalten bleiben wie gehabt.
4. PRs mit `Closes #123` verknüpfen – dann erkennt die Release-Prüfung die geplante Version.

### Ablauf

```text
feat/… ─PR─▶ main   (CI, kein Deploy, Tracker-Issue wird aktualisiert)
fix/…  ─PR─▶ main   (dito)
                │
   pnpm release 1.4.0   oder   Actions → „Release vorbereiten“
                │
release/1.4.0 ─PR „Release 1.4.0“─▶ main
                │
   Checks → Build → D1-Migrationen → Deploy → Tag v1.4.0 + Release → Milestone zu
```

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
| PR-Check **Release-Prüfung** | Release-PR: Versionen gleich, genau ein Schritt, Tag neu, Notizen vorhanden und kein Entwurf mehr (sonst ❌). Warnung bei Patch mit neuen Features oder Versionsänderung außerhalb `release/…`. Normale PRs: Warnung ohne Milestone. |
| Deploy-Workflow | Version schon getaggt → kein Build. Neue Version → Deploy, danach Tag + Release + Milestone schließen. |
| Issue **🚀 Nicht veröffentlichte Änderungen** | Automatisch nach jedem Merge: Liste der unveröffentlichten PRs, Milestone-Fortschritt, Hinweis „Release X bereit“. Schließt sich nach dem Release. |
| Workflow **Deploy Staging** | PR mit Label `staging` (oder Run workflow) → Build, Migrationen und Deploy auf die Staging-Umgebung, URL als PR-Kommentar. Siehe [staging.md](staging.md). |

**Hotfix**: `pnpm release patch` nimmt alles mit, was auf `main` liegt. Liegen dort schon neue Features, warnt die Prüfung – dann lieber als Minor veröffentlichen. Deshalb: nur Fertiges mergen, getestet wird auf dem Branch – bei Migrationen oder Durable-Object-Änderungen auf Staging.

**Notfall-Redeploy** desselben Stands: im Actions-Lauf des Releases „Re-run jobs“ – kein neuer Build ohne Version.

### Einmalig einrichten

1. Branch-Schutz für `main` (Settings → Branches → Add rule): *Require a pull request* + *Require status checks*: `CI / Checks` und `CI / Release-Prüfung`.
2. Milestones für die nächsten Versionen anlegen und Issues zuordnen.
3. Project-Ansicht „Releases“ (Group by Milestone) anlegen.

## App-Seiten

| Nav | Route | Inhalt |
|-----|-------|--------|
| Infos zur App | `/einstellungen/infos` | Version, Roadmap |
| Feedback | `/einstellungen/feedback` | Melden, eigene Meldungen |

`/einstellungen/ueber` leitet auf Infos um.
