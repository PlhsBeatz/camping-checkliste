#!/usr/bin/env node
// Release vorbereiten (Schritt 1 von 2).
//
//   pnpm release patch | minor | major | 1.4.0
//
// Legt den Branch `release/X.Y.Z` an, hebt die Version in package.json + app-version.ts an
// und schreibt den Entwurf der Release-Notizen nach docs/releases/vX.Y.Z.md.
// Danach: Notizen bearbeiten und `pnpm release:publish` ausführen (committet, pusht, öffnet den PR).
//
// In GitHub Actions (Workflow „Release vorbereiten“) läuft dasselbe Skript mit `--ci`.

import { schreibeChangelog } from '../changelog.mjs'
import { releaseAbgleich } from '../hilfe/abgleich.mjs'
import { writeFileSync, mkdirSync, existsSync } from 'node:fs'
import {
  BUMP_LABEL,
  IS_CI,
  NOTES_DIR,
  bumpType,
  bumpVersion,
  bumpWarnings,
  buildNotesDraft,
  compareVersions,
  fail,
  findMilestone,
  formatVersion,
  git,
  gitSafe,
  info,
  latestTagVersion,
  mergedPullRequests,
  notesPath,
  notesRelPath,
  parseVersion,
  readAppVersion,
  readPackageVersion,
  setOutput,
  warn,
  writeVersion,
} from './lib.mjs'

const args = process.argv.slice(2)
const ci = args.includes('--ci') || IS_CI
const target = args.find((a) => !a.startsWith('--'))

if (!target) {
  fail('Bitte Ziel angeben: pnpm release patch | minor | major | X.Y.Z')
}

// --- Ausgangslage prüfen ---------------------------------------------------
const branch = git('rev-parse', '--abbrev-ref', 'HEAD')
if (branch !== 'main') fail(`Release nur von „main“ aus vorbereiten (aktuell: ${branch}). → git switch main`)

if (!ci) {
  const dirty = git('status', '--porcelain')
  if (dirty) fail('Es gibt nicht committete Änderungen. Bitte erst committen oder verwerfen.')
  info('Hole aktuellen Stand von GitHub …')
  git('pull', '--ff-only', '--quiet')
}
git('fetch', '--tags', '--quiet', '--force')

const current = latestTagVersion()
if (!current) fail('Kein Versions-Tag (vX.Y.Z) gefunden.')

const pkgVersion = readPackageVersion()
const appVersion = readAppVersion()
if (pkgVersion !== appVersion) {
  fail(`package.json (${pkgVersion}) und app-version.ts (${appVersion}) sind nicht gleich.`)
}
if (compareVersions(pkgVersion, current) !== 0) {
  fail(
    `Auf main steht bereits Version ${pkgVersion}, letzter Tag ist v${current}. ` +
      'Läuft schon ein Release? Erst dieses abschließen.'
  )
}

// --- Zielversion bestimmen --------------------------------------------------
let next
if (['patch', 'minor', 'major'].includes(target)) {
  next = bumpVersion(current, target)
} else if (parseVersion(target)) {
  next = formatVersion(parseVersion(target))
} else {
  fail(`Unbekanntes Ziel „${target}“. Erlaubt: patch, minor, major oder eine Version wie 1.4.0.`)
}

const type = bumpType(current, next)
if (!type) {
  fail(
    `${next} ist kein erlaubter Schritt ab ${current}. Möglich: ` +
      `${bumpVersion(current, 'patch')}, ${bumpVersion(current, 'minor')} oder ${bumpVersion(current, 'major')}.`
  )
}

const releaseBranch = `release/${next}`
if (gitSafe('ls-remote', '--exit-code', '--heads', 'origin', releaseBranch)) {
  fail(`Branch ${releaseBranch} gibt es schon auf GitHub – offenen Release-PR prüfen.`)
}

info(`\n${BUMP_LABEL[type]}-Release: ${current} → ${next}\n`)

// --- Änderungen & Milestone -------------------------------------------------
const prs = mergedPullRequests(current)
const contentPrs = prs.filter((pr) => !pr.branch?.startsWith('release/'))
if (!contentPrs.length) warn(`Seit v${current} wurden keine PRs gemergt – das Release wäre leer.`)
else info(`${contentPrs.length} PR(s) seit v${current}:\n${contentPrs.map((p) => `  #${p.number} ${p.title}`).join('\n')}\n`)

for (const w of bumpWarnings(type, prs)) warn(w)

const milestone = findMilestone(next)
if (!milestone) {
  warn(`Kein Milestone „${next}“ gefunden – Notizen nur aus den PRs.`)
} else if (milestone.open_issues > 0) {
  warn(`Milestone ${next} hat noch ${milestone.open_issues} offene(s) Issue(s). Diese kommen nicht mit ins Release.`)
}

// --- Handbuch ----------------------------------------------------------------
// Nur ein Hinweis: Lücken lassen sich noch auf dem Release-Branch schließen.
try {
  releaseAbgleich()
} catch (e) {
  warn(`Handbuch-Abgleich nicht möglich: ${e.message}`)
}

// --- Branch, Version, Notizen ----------------------------------------------
git('switch', '-c', releaseBranch)
writeVersion(next)
mkdirSync(NOTES_DIR, { recursive: true })
const file = notesPath(next)
if (!existsSync(file)) {
  writeFileSync(file, buildNotesDraft({ version: next, previous: current, prs, milestone }))
}
schreibeChangelog()

setOutput('version', next)
setOutput('branch', releaseBranch)

info(`✔ Branch ${releaseBranch} angelegt, Version auf ${next} gesetzt.`)
info(`✔ Entwurf: ${notesRelPath(next)}`)
if (!ci) {
  info(`
Nächste Schritte:
  1. ${notesRelPath(next)} ausformulieren und die ENTWURF-Zeile entfernen
     (geht auch später noch im PR auf GitHub).
  2. Offene Punkte aus dem Handbuch-Abgleich oben erledigen und committen
     (in Claude Code: /handbuch-abgleich)
  3. pnpm release:publish   → committet, pusht und öffnet den PR „Release ${next}“
  4. PR auf GitHub mergen   → Deploy + Tag v${next} + GitHub-Release laufen automatisch

Abbrechen: git restore . ; git clean -fq docs/releases ; git switch main ; git branch -D ${releaseBranch}`)
}
