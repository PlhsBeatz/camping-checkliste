// Gemeinsame Release-Logik für lokale Befehle (`pnpm release …`) und GitHub Actions.
// Keine npm-Dependencies: läuft mit reinem Node 22 + `git` + `gh` (GitHub CLI).
// Authentifizierung für `gh`: lokal über `gh auth login`, in Actions über GH_TOKEN.

import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync, appendFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
export const PACKAGE_JSON = join(ROOT, 'package.json')
export const APP_VERSION_TS = join(ROOT, 'src', 'lib', 'app-version.ts')
export const NOTES_DIR = join(ROOT, 'docs', 'releases')
/** Marker im Notizen-Entwurf – solange er drin ist, schlägt die Release-Prüfung fehl. */
export const DRAFT_MARKER = '<!-- ENTWURF'
export const TRACKER_LABEL = 'release-tracker'
export const TRACKER_TITLE = '🚀 Nicht veröffentlichte Änderungen'

export const IS_CI = process.env.GITHUB_ACTIONS === 'true'

// ---------------------------------------------------------------------------
// Ausgabe
// ---------------------------------------------------------------------------

export function info(msg) {
  console.log(msg)
}

/** Warnung – in Actions als Annotation, lokal gelb. */
export function warn(msg) {
  if (IS_CI) console.log(`::warning::${msg}`)
  else console.warn(`\x1b[33m⚠ ${msg}\x1b[0m`)
}

/** Fehler ausgeben (beendet nicht). */
export function error(msg) {
  if (IS_CI) console.log(`::error::${msg}`)
  else console.error(`\x1b[31m✖ ${msg}\x1b[0m`)
}

export function fail(msg) {
  error(msg)
  process.exit(1)
}

/** Schreibt key=value in $GITHUB_OUTPUT (nur in Actions). */
export function setOutput(key, value) {
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `${key}=${value}\n`)
}

/** Hängt Markdown an die Job-Zusammenfassung an (nur in Actions). */
export function summary(markdown) {
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${markdown}\n`)
}

// ---------------------------------------------------------------------------
// Prozesse
// ---------------------------------------------------------------------------

export function run(cmd, args, { allowFail = false, input } = {}) {
  try {
    return execFileSync(cmd, args, {
      cwd: ROOT,
      encoding: 'utf8',
      input,
      stdio: [input === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'],
    }).trim()
  } catch (e) {
    if (allowFail) return null
    const stderr = e.stderr ? String(e.stderr).trim() : ''
    throw new Error(`${cmd} ${args.join(' ')} fehlgeschlagen${stderr ? `:\n${stderr}` : ''}`)
  }
}

export const git = (...args) => run('git', args)
export const gitSafe = (...args) => run('git', args, { allowFail: true })

export function gh(args, opts) {
  return run('gh', args, opts)
}

export function ghJson(args) {
  const out = gh(args)
  return out ? JSON.parse(out) : null
}

let repoCache = null
/** „owner/name“ des Repos. */
export function repo() {
  if (repoCache) return repoCache
  repoCache = process.env.GITHUB_REPOSITORY || gh(['repo', 'view', '--json', 'nameWithOwner', '-q', '.nameWithOwner'])
  return repoCache
}

export function graphql(query, variables = {}) {
  const args = ['api', 'graphql', '-f', `query=${query}`]
  for (const [k, v] of Object.entries(variables)) {
    args.push(typeof v === 'number' ? '-F' : '-f', `${k}=${v}`)
  }
  return ghJson(args).data
}

// ---------------------------------------------------------------------------
// SemVer
// ---------------------------------------------------------------------------

const SEMVER_RE = /^v?(\d+)\.(\d+)\.(\d+)$/

export function parseVersion(v) {
  const m = SEMVER_RE.exec(String(v).trim())
  if (!m) return null
  return { major: +m[1], minor: +m[2], patch: +m[3] }
}

export function formatVersion({ major, minor, patch }) {
  return `${major}.${minor}.${patch}`
}

export function compareVersions(a, b) {
  const pa = typeof a === 'string' ? parseVersion(a) : a
  const pb = typeof b === 'string' ? parseVersion(b) : b
  return pa.major - pb.major || pa.minor - pb.minor || pa.patch - pb.patch
}

export function bumpVersion(base, type) {
  const v = parseVersion(base)
  if (type === 'major') return formatVersion({ major: v.major + 1, minor: 0, patch: 0 })
  if (type === 'minor') return formatVersion({ major: v.major, minor: v.minor + 1, patch: 0 })
  if (type === 'patch') return formatVersion({ major: v.major, minor: v.minor, patch: v.patch + 1 })
  throw new Error(`Unbekannter Versionsschritt: ${type}`)
}

/** Welcher Schritt führt von `from` nach `to`? `null`, wenn es kein erlaubter Einzelschritt ist. */
export function bumpType(from, to) {
  for (const type of ['patch', 'minor', 'major']) {
    if (bumpVersion(from, type) === formatVersion(parseVersion(to))) return type
  }
  return null
}

export const BUMP_LABEL = { patch: 'Patch', minor: 'Minor', major: 'Major' }

// ---------------------------------------------------------------------------
// Versionen im Repo
// ---------------------------------------------------------------------------

/** Höchster SemVer-Tag `vX.Y.Z` (z. B. „1.2.1“) oder null. */
export function latestTagVersion() {
  const tags = (gitSafe('tag', '--list', 'v*') || '').split('\n').filter((t) => parseVersion(t))
  if (!tags.length) return null
  tags.sort((a, b) => compareVersions(b, a))
  return formatVersion(parseVersion(tags[0]))
}

export function tagExists(version) {
  return Boolean(gitSafe('rev-parse', '-q', '--verify', `refs/tags/v${version}`))
}

export function readPackageVersion(source = readFileSync(PACKAGE_JSON, 'utf8')) {
  return JSON.parse(source).version
}

export function readAppVersion(source = readFileSync(APP_VERSION_TS, 'utf8')) {
  const m = /export const APP_VERSION = '([^']+)'/.exec(source)
  return m ? m[1] : null
}

/** Datei-Inhalt eines anderen Git-Stands (z. B. Base-Branch eines PRs). */
export function readAtRef(ref, relPath) {
  return gitSafe('show', `${ref}:${relPath}`)
}

/** Setzt die Version in package.json und app-version.ts (Formatierung bleibt erhalten). */
export function writeVersion(version) {
  const pkg = readFileSync(PACKAGE_JSON, 'utf8')
  const nextPkg = pkg.replace(/("version"\s*:\s*")[^"]+(")/, `$1${version}$2`)
  if (nextPkg === pkg && readPackageVersion(pkg) !== version) throw new Error('Version in package.json nicht gefunden')
  writeFileSync(PACKAGE_JSON, nextPkg)

  const ts = readFileSync(APP_VERSION_TS, 'utf8')
  const nextTs = ts.replace(/(export const APP_VERSION = ')[^']+(')/, `$1${version}$2`)
  if (nextTs === ts && readAppVersion(ts) !== version) throw new Error('APP_VERSION in app-version.ts nicht gefunden')
  writeFileSync(APP_VERSION_TS, nextTs)
}

export function notesPath(version) {
  return join(NOTES_DIR, `v${version}.md`)
}

export function notesRelPath(version) {
  return `docs/releases/v${version}.md`
}

// ---------------------------------------------------------------------------
// Änderungen seit dem letzten Release
// ---------------------------------------------------------------------------

/**
 * PRs, die seit `sinceTag` auf `ref` gemergt wurden – inkl. Labels und verknüpfter Issues.
 * Erkennt Merge-Commits („Merge pull request #12 …“) und Squash-Commits („… (#12)“).
 */
export function mergedPullRequests(sinceVersion, ref = 'HEAD') {
  const range = sinceVersion ? `v${sinceVersion}..${ref}` : ref
  const subjects = (gitSafe('log', '--first-parent', '--format=%s', range) || '').split('\n').filter(Boolean)
  const numbers = new Set()
  for (const s of subjects) {
    const merge = /^Merge pull request #(\d+)/.exec(s)
    if (merge) {
      numbers.add(+merge[1])
      continue
    }
    const squash = /\(#(\d+)\)\s*$/.exec(s)
    if (squash) numbers.add(+squash[1])
  }
  if (!numbers.size) return []
  return fetchPullRequests([...numbers])
}

/**
 * Issues, zu denen ein PR laut Text gehört, ohne sie zu schließen: „Teil von #12“, „Teil 2 von #12“
 * oder die Nummer im Titel („… (#12, Teil 1)“). Beiläufige Erwähnungen zählen nicht.
 */
export function teilVonIssues({ title, body }) {
  const ausTitel = [...(title || '').matchAll(/(?<![\w/])#(\d+)\b/g)]
  const ausText = [...(body || '').matchAll(/\bTeil\s+(?:\d+\s+)?(?:von|zu)\s+(?:Issue\s+)?#(\d+)\b/gi)]
  return [...new Set([...ausTitel, ...ausText].map((m) => Number(m[1])))]
}

/** Geplante Version: eigener Milestone, sonst der eines verknüpften Issues. */
export function geplanteVersion(pr) {
  return pr.milestone || pr.issues.find((i) => i.milestone)?.milestone || pr.teilVon?.find((i) => i.milestone)?.milestone || null
}

/** Nummer und Milestone der genannten Issues. PRs und unbekannte Nummern fallen raus. */
export function issueMilestones(numbers) {
  if (!numbers.length) return []
  const [owner, name] = repo().split('/')
  const fields = numbers
    .map((n) => `i${n}: issueOrPullRequest(number: ${n}) { ... on Issue { number milestone { title } } }`)
    .join('\n')
  try {
    const data = graphql(`query($owner: String!, $name: String!) { repository(owner: $owner, name: $name) { ${fields} } }`, {
      owner,
      name,
    })
    return Object.values(data.repository)
      .filter((i) => i?.number)
      .map((i) => ({ number: i.number, milestone: i.milestone?.title ?? null }))
  } catch (e) {
    // Nur für Hinweise gebraucht – eine falsche Nummer im Text darf nichts abbrechen
    warn(`Genannte Issues konnten nicht geladen werden: ${e.message}`)
    return []
  }
}

/** Lädt PRs per GraphQL (eine Anfrage für alle, dazu eine für „Teil von #…“). Nicht gemergte Nummern/Issues fallen raus. */
export function fetchPullRequests(numbers) {
  const [owner, name] = repo().split('/')
  const fields = numbers
    .map(
      (n) => `p${n}: issueOrPullRequest(number: ${n}) {
        ... on PullRequest {
          number title body url merged mergedAt headRefName
          labels(first: 20) { nodes { name } }
          milestone { title }
          closingIssuesReferences(first: 10) {
            nodes { number title url labels(first: 20) { nodes { name } } milestone { title } }
          }
        }
      }`
    )
    .join('\n')
  const data = graphql(`query($owner: String!, $name: String!) { repository(owner: $owner, name: $name) { ${fields} } }`, {
    owner,
    name,
  })
  const gemergt = Object.values(data.repository).filter((pr) => pr && pr.merged)
  const ohneVersion = gemergt.filter(
    (pr) => !isReleasePr({ branch: pr.headRefName }) && !pr.milestone && !pr.closingIssuesReferences.nodes.some((i) => i.milestone)
  )
  const genannt = new Map(issueMilestones([...new Set(ohneVersion.flatMap(teilVonIssues))]).map((i) => [i.number, i]))
  return gemergt
    .map((pr) => ({
      number: pr.number,
      title: pr.title,
      url: pr.url,
      branch: pr.headRefName,
      mergedAt: pr.mergedAt,
      labels: pr.labels.nodes.map((l) => l.name),
      milestone: pr.milestone?.title ?? null,
      issues: pr.closingIssuesReferences.nodes.map((i) => ({
        number: i.number,
        title: i.title,
        url: i.url,
        labels: i.labels.nodes.map((l) => l.name),
        milestone: i.milestone?.title ?? null,
      })),
      teilVon: teilVonIssues(pr).flatMap((n) => genannt.get(n) ?? []),
    }))
    .sort((a, b) => a.number - b.number)
}

/** Release-PRs (Branch `release/…`) zählen nicht als inhaltliche Änderung. */
export function isReleasePr(pr) {
  return pr.branch?.startsWith('release/')
}

/**
 * Kategorie fürs Release: neu / behoben / geändert.
 * Vorrang hat das Präfix im PR-Titel (feat:/fix:/chore:/ci:/…), sonst Labels von PR und verknüpften Issues.
 */
export function categorize(pr) {
  const prefix = /^(\w+)(\([^)]*\))?!?:/.exec(pr.title.trim())?.[1]?.toLowerCase()
  if (prefix === 'feat') return 'added'
  if (prefix === 'fix') return 'fixed'
  if (prefix) return 'changed'
  const labels = new Set([...pr.labels, ...pr.issues.flatMap((i) => i.labels)])
  if (labels.has('bug')) return 'fixed'
  if (labels.has('enhancement')) return 'added'
  return 'changed'
}

/** Passt der Versionsschritt zu den Änderungen? Gibt Warntexte zurück. */
export function bumpWarnings(type, prs) {
  const content = prs.filter((pr) => !isReleasePr(pr))
  const warnings = []
  if (type === 'patch') {
    const features = content.filter((pr) => categorize(pr) === 'added')
    if (features.length) {
      warnings.push(
        `Patch-Release enthält neue Funktionen (${features.map((p) => `#${p.number}`).join(', ')}) – eher ein Minor-Release?`
      )
    }
  }
  return warnings
}

// ---------------------------------------------------------------------------
// Milestones
// ---------------------------------------------------------------------------

export function milestones(state = 'open') {
  return ghJson(['api', `repos/${repo()}/milestones?state=${state}&per_page=100`]) || []
}

export function findMilestone(version, state = 'all') {
  return milestones(state).find((m) => parseVersion(m.title) && formatVersion(parseVersion(m.title)) === version) || null
}

/** Geschlossene Issues eines Milestones (für Notizen, falls nicht über PRs verknüpft). */
export function milestoneIssues(milestoneNumber, state = 'all') {
  return (
    ghJson(['api', `repos/${repo()}/issues?milestone=${milestoneNumber}&state=${state}&per_page=100`]) || []
  ).filter((i) => !i.pull_request)
}

// ---------------------------------------------------------------------------
// Release-Notizen
// ---------------------------------------------------------------------------

function stripPrefix(title) {
  return title.replace(/^(feat|fix|chore|docs|refactor|perf|style|test|build|ci)(\([^)]*\))?!?:\s*/i, '')
}

/** Erzeugt den Entwurf `docs/releases/vX.Y.Z.md` im Stil der bisherigen Releases. */
// Kein „Full Changelog“-Link: das Repository ist privat, der Link wäre für Leser der App tot.
export function buildNotesDraft({ prs, milestone }) {
  const content = prs.filter((pr) => !isReleasePr(pr))
  const groups = { added: [], changed: [], fixed: [] }
  const seenIssues = new Set()

  for (const pr of content) {
    const cat = categorize(pr)
    if (pr.issues.length) {
      for (const issue of pr.issues) {
        if (seenIssues.has(issue.number)) continue
        seenIssues.add(issue.number)
        groups[cat].push(`- **${stripPrefix(issue.title)}** – <!-- kurz beschreiben --> (#${issue.number})`)
      }
    } else {
      groups[cat].push(`- **${stripPrefix(pr.title)}** – <!-- kurz beschreiben --> (#${pr.number})`)
    }
  }

  // Erledigte Milestone-Issues ohne verknüpften PR trotzdem aufführen
  if (milestone) {
    for (const issue of milestoneIssues(milestone.number, 'closed')) {
      if (seenIssues.has(issue.number)) continue
      seenIssues.add(issue.number)
      const labels = issue.labels.map((l) => l.name)
      const cat = labels.includes('bug') ? 'fixed' : labels.includes('enhancement') ? 'added' : 'changed'
      groups[cat].push(`- **${issue.title}** – <!-- kurz beschreiben --> (#${issue.number})`)
    }
  }

  const section = (title, lines) => (lines.length ? `### ${title}\n${lines.join('\n')}\n\n` : '')
  const tech = content.map((pr) => `- ${pr.title.replace(/\s*\(#\d+\)\s*$/, '')} (#${pr.number})`).join('\n')

  return `${DRAFT_MARKER} – diese Zeile entfernen, wenn die Notizen fertig sind.
     Tipp: Überschrift und Einleitung in Alltagssprache, Technisches nur in <details>. -->
## <Emoji> <Titel des Releases>

<Ein, zwei Sätze: Worum geht es in diesem Release?>

${section('Neu', groups.added)}${section('Geändert', groups.changed)}${section('Behoben', groups.fixed)}<details>
<summary>Technische Details</summary>

${tech || '- (keine PRs gefunden)'}

</details>
`
}
