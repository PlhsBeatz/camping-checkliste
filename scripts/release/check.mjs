#!/usr/bin/env node
// Release-Prüfung für Pull-Requests (Workflow release-check.yml).
//
// PR mit Versionsänderung (Release-PR):
//   ✖ package.json und app-version.ts müssen gleich sein
//   ✖ genau ein erlaubter Schritt ab dem letzten Tag (kein Überspringen), Tag existiert noch nicht
//   ✖ docs/releases/vX.Y.Z.md muss existieren und darf keinen ENTWURF-Marker mehr enthalten
//   ⚠ Versionsänderung außerhalb eines release/-Branches
//   ⚠ Patch-Release, obwohl neue Funktionen gemergt wurden
//
// PR ohne Versionsänderung (normaler Feature-/Fix-PR):
//   ✖ release/-Branch ohne Versionsänderung
//   ⚠ weder PR noch zugehöriges Issue („Closes #…“, „Teil von #…“) hat einen Milestone (= Version nicht geplant)
//   ⚠ PR hat einen Milestone, obwohl sein Issue denselben trägt (doppelt auf der Milestone-Seite)
//
// Env: BASE_REF, BASE_SHA, HEAD_REF, PR_NUMBER (setzt release-check.yml), GH_TOKEN für `gh`.
// Verglichen wird mit BASE_SHA (Basis-Commit des PR-Ereignisses), sonst mit origin/BASE_REF.
// Grund: Startet die Prüfung erst nach dem Merge, steht die neue Version schon auf main –
// der Vergleich mit origin/main meldete dann fälschlich „ändert die Version nicht“.

import { existsSync, readFileSync } from 'node:fs'
import {
  BUMP_LABEL,
  DRAFT_MARKER,
  bumpType,
  bumpVersion,
  bumpWarnings,
  compareVersions,
  error,
  geplanteVersion,
  graphql,
  info,
  issueMilestones,
  latestTagVersion,
  mergedPullRequests,
  notesPath,
  notesRelPath,
  readAppVersion,
  readAtRef,
  readPackageVersion,
  repo,
  summary,
  tagExists,
  teilVonIssues,
  warn,
} from './lib.mjs'

/**
 * Prüft die Versionsdateien + Notizen im Arbeitsverzeichnis.
 * @param {{ strictDraft?: boolean, baseRef?: string }} opts
 */
export function validateRelease({ strictDraft = true, baseRef = 'HEAD' } = {}) {
  const errors = []
  const warnings = []
  const pkg = readPackageVersion()
  const app = readAppVersion()
  const current = latestTagVersion()

  if (pkg !== app) errors.push(`package.json (${pkg}) und app-version.ts (${app}) sind nicht gleich.`)
  if (!current) {
    errors.push('Kein Versions-Tag (vX.Y.Z) gefunden.')
    return { errors, warnings, version: pkg, type: null }
  }

  const type = bumpType(current, pkg)
  if (tagExists(pkg)) {
    errors.push(`Version ${pkg} ist schon veröffentlicht (Tag v${pkg} existiert).`)
  } else if (!type) {
    errors.push(
      `${pkg} ist kein erlaubter Schritt ab ${current}. Möglich: ` +
        `${bumpVersion(current, 'patch')}, ${bumpVersion(current, 'minor')} oder ${bumpVersion(current, 'major')}.`
    )
  }

  const file = notesPath(pkg)
  if (!existsSync(file)) {
    errors.push(`Release-Notizen fehlen: ${notesRelPath(pkg)} (pnpm release … legt einen Entwurf an).`)
  } else if (readFileSync(file, 'utf8').includes(DRAFT_MARKER)) {
    const msg = `${notesRelPath(pkg)} ist noch ein Entwurf – ausformulieren und die ENTWURF-Zeile entfernen.`
    if (strictDraft) errors.push(msg)
    else warnings.push(msg)
  }

  if (type) {
    try {
      warnings.push(...bumpWarnings(type, mergedPullRequests(current, baseRef)))
    } catch (e) {
      warnings.push(`PRs seit v${current} konnten nicht geladen werden: ${e.message}`)
    }
  }

  return { errors, warnings, version: pkg, previous: current, type }
}

/** Milestone des PRs bzw. der Issues, zu denen er gehört. */
function prPlanning(number) {
  const [owner, name] = repo().split('/')
  const data = graphql(
    `query($owner: String!, $name: String!, $number: Int!) {
      repository(owner: $owner, name: $name) {
        pullRequest(number: $number) {
          title body
          milestone { title }
          closingIssuesReferences(first: 10) { nodes { number milestone { title } } }
        }
      }
    }`,
    { owner, name, number: Number(number) }
  )
  const pr = data.repository.pullRequest
  return {
    milestone: pr.milestone?.title ?? null,
    issues: pr.closingIssuesReferences.nodes.map((i) => ({ number: i.number, milestone: i.milestone?.title ?? null })),
    teilVon: issueMilestones(teilVonIssues(pr)),
  }
}

function main() {
  const baseRef = process.env.BASE_REF || 'main'
  const headRef = process.env.HEAD_REF || ''
  const prNumber = process.env.PR_NUMBER
  const baseSha = process.env.BASE_SHA?.trim()
  const base = baseSha && readAtRef(baseSha, 'package.json') ? baseSha : `origin/${baseRef}`

  const basePkgSrc = readAtRef(base, 'package.json')
  const baseAppSrc = readAtRef(base, 'src/lib/app-version.ts')
  const basePkg = basePkgSrc ? readPackageVersion(basePkgSrc) : null
  const baseApp = baseAppSrc ? readAppVersion(baseAppSrc) : null
  const changed = readPackageVersion() !== basePkg || readAppVersion() !== baseApp

  const errors = []
  const warnings = []
  const lines = []

  if (changed) {
    const result = validateRelease({ strictDraft: true, baseRef: base })
    errors.push(...result.errors)
    warnings.push(...result.warnings)
    if (basePkg && compareVersions(result.version, basePkg) <= 0) {
      errors.push(`Version ${result.version} ist nicht höher als auf ${baseRef} (${basePkg}).`)
    }
    if (headRef !== `release/${result.version}`) {
      warnings.push(
        `Versionsänderung außerhalb von release/${result.version} – Releases bitte über „pnpm release …“ ` +
          'oder den Workflow „Release vorbereiten“ anlegen.'
      )
    }
    lines.push(
      `**Release-PR:** ${result.previous ?? '?'} → **${result.version}**` +
        (result.type ? ` (${BUMP_LABEL[result.type]})` : '') +
        '. Nach dem Merge: Deploy + Tag + GitHub-Release.'
    )
  } else {
    if (headRef.startsWith('release/')) {
      errors.push(`Branch ${headRef} ändert die Version nicht.`)
    }
    if (prNumber) {
      try {
        const plan = prPlanning(prNumber)
        const planned = geplanteVersion(plan)
        const zugehoerig = [...new Map([...plan.issues, ...plan.teilVon].map((i) => [i.number, i])).values()]
        if (planned) {
          lines.push(`**Geplant für:** ${planned}. Kein Deploy beim Merge – erst mit dem Release-PR.`)
          const doppelt = plan.milestone && zugehoerig.find((i) => i.milestone === plan.milestone)
          if (doppelt) {
            warnings.push(
              `Milestone ${plan.milestone} steht schon an Issue #${doppelt.number} – bitte am PR entfernen, sonst erscheint beides auf der Milestone-Seite.`
            )
          }
        } else {
          warnings.push(
            zugehoerig.length
              ? `Verknüpfte Issues (${zugehoerig.map((i) => `#${i.number}`).join(', ')}) haben keinen Milestone – für welche Version ist das geplant?`
              : 'PR hat weder Milestone noch zugehöriges Issue („Closes #…“ oder „Teil von #…“) – für welche Version ist das geplant?'
          )
        }
      } catch (e) {
        warnings.push(`Milestone konnte nicht geprüft werden: ${e.message}`)
      }
    }
    lines.push('Keine Versionsänderung → beim Merge wird **nicht** deployt.')
  }

  for (const w of warnings) warn(w)
  for (const e of errors) error(e)

  summary(
    ['## Release-Prüfung', '', ...lines, '', ...errors.map((e) => `- ❌ ${e}`), ...warnings.map((w) => `- ⚠️ ${w}`)].join(
      '\n'
    )
  )
  info(errors.length ? `\n${errors.length} Fehler.` : '\nRelease-Prüfung ok.')
  if (errors.length) process.exit(1)
}

// Nur als CLI ausführen, nicht beim Import durch publish.mjs
if (process.argv[1]?.replace(/\\/g, '/').endsWith('scripts/release/check.mjs')) {
  main()
}
