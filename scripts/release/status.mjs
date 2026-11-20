#!/usr/bin/env node
// Überblick im Terminal:  pnpm release:status
// Zeigt die live Version, was seit dem letzten Release auf main liegt und die geplanten Milestones.

import {
  BUMP_LABEL,
  bumpType,
  bumpWarnings,
  compareVersions,
  git,
  info,
  isReleasePr,
  latestTagVersion,
  mergedPullRequests,
  milestones,
  parseVersion,
  warn,
} from './lib.mjs'

git('fetch', '--tags', '--quiet', '--force')
git('fetch', 'origin', 'main', '--quiet')

const current = latestTagVersion()
info(`Live: ${current}  (Tag v${current})\n`)

const prs = mergedPullRequests(current, 'origin/main').filter((pr) => !isReleasePr(pr))
if (prs.length) {
  info(`Auf main, noch nicht veröffentlicht (${prs.length}):`)
  for (const pr of prs) {
    const planned = pr.milestone || pr.issues.find((i) => i.milestone)?.milestone
    info(`  #${pr.number} ${pr.title}${planned ? `  [${planned}]` : '  [ohne Milestone]'}`)
  }
} else {
  info('Auf main ist nichts Unveröffentlichtes.')
}

const planned = milestones('open')
  .filter((m) => parseVersion(m.title) && compareVersions(m.title, current) > 0)
  .sort((a, b) => compareVersions(a.title, b.title))

info('\nGeplante Versionen:')
if (!planned.length) info('  (keine offenen Versions-Milestones)')
for (const m of planned) {
  const type = bumpType(current, m.title)
  const total = m.open_issues + m.closed_issues
  const state = m.open_issues === 0 && total > 0 ? 'bereit ✔' : `${m.closed_issues}/${total} erledigt`
  info(`  ${m.title}  ${type ? BUMP_LABEL[type] : 'später'}  ·  ${state}`)
  if (type) for (const w of bumpWarnings(type, prs)) warn(`  ${w}`)
}

const next = planned.find((m) => m.open_issues === 0 && m.closed_issues > 0 && bumpType(current, m.title))
if (next) info(`\n→ Bereit: pnpm release ${next.title}`)
