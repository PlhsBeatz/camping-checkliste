#!/usr/bin/env node
// Release vorbereiten (Schritt 2 von 2).
//
//   pnpm release:publish
//
// Prüft Version + Notizen, committet auf dem Branch `release/X.Y.Z`, pusht und öffnet den
// PR „Release X.Y.Z“. Der Merge des PRs löst Deploy, Tag und GitHub-Release aus.

import { readFileSync } from 'node:fs'
import { validateRelease } from './check.mjs'
import {
  APP_VERSION_TS,
  BUMP_LABEL,
  PACKAGE_JSON,
  fail,
  findMilestone,
  gh,
  git,
  info,
  notesPath,
  notesRelPath,
  readPackageVersion,
  setOutput,
  warn,
} from './lib.mjs'

const version = readPackageVersion()
const branch = git('rev-parse', '--abbrev-ref', 'HEAD')
if (branch !== `release/${version}`) {
  fail(`Bitte auf dem Branch release/${version} ausführen (aktuell: ${branch}). Erst „pnpm release …“.`)
}

// Entwurf ist hier noch erlaubt – fertig formulieren geht auch im PR. Die PR-Prüfung blockiert dann.
const result = validateRelease({ strictDraft: false })
for (const w of result.warnings) warn(w)
if (result.errors.length) {
  result.errors.forEach((e) => console.error(`✖ ${e}`))
  process.exit(1)
}

// --- Commit & Push ---------------------------------------------------------
git('add', PACKAGE_JSON, APP_VERSION_TS, notesPath(version), 'CHANGELOG.md')
const staged = git('diff', '--cached', '--name-only')
if (staged) {
  git('commit', '--quiet', '-m', `chore(release): ${version}`)
  info(`✔ Commit „chore(release): ${version}“`)
}
git('push', '--quiet', '-u', 'origin', branch)
info(`✔ ${branch} gepusht`)

// --- PR ---------------------------------------------------------------------
const existing = gh(['pr', 'list', '--head', branch, '--state', 'open', '--json', 'url', '-q', '.[0].url'])
if (existing) {
  info(`✔ PR existiert bereits: ${existing}`)
  setOutput('pr_url', existing)
  process.exit(0)
}

const notes = readFileSync(notesPath(version), 'utf8')
const body = `## Release ${version} (${BUMP_LABEL[result.type]}, vorher ${result.previous})

Beim Merge dieses PRs:
1. Checks → Build → D1-Migrationen → Deploy
2. Tag \`v${version}\` + GitHub-Release mit dem Text aus \`${notesRelPath(version)}\`
3. Milestone ${version} wird geschlossen (falls vorhanden)

- [ ] Release-Notizen ausformuliert (ENTWURF-Zeile entfernt)
- [ ] Alle geplanten Issues erledigt
- [ ] Handbuch abgeglichen (Ergebnis in der Zusammenfassung der „Release-Prüfung“)

---

### Vorschau der Release-Notizen

${notes}`

const args = ['pr', 'create', '--base', 'main', '--head', branch, '--title', `Release ${version}`, '--body-file', '-']
if (findMilestone(version, 'open')) args.push('--milestone', version)
const url = gh(args, { input: body })
setOutput('pr_url', url)
info(`✔ PR geöffnet: ${url}`)
info('\nNach dem Merge lokal: git switch main ; git pull')
