#!/usr/bin/env node
// Pflegt das Issue „🚀 Nicht veröffentlichte Änderungen“ (deploy.yml, nach jedem Push auf main).
//
// - Listet alle PRs, die seit dem letzten Release gemergt wurden
// - Zeigt offene Versions-Milestones mit Fortschritt; meldet „bereit“, wenn ein Milestone erledigt ist
// - Schließt sich automatisch, sobald nichts mehr unveröffentlicht ist (= direkt nach einem Release)

import {
  TRACKER_LABEL,
  TRACKER_TITLE,
  bumpType,
  compareVersions,
  formatVersion,
  gh,
  ghJson,
  info,
  isReleasePr,
  latestTagVersion,
  mergedPullRequests,
  milestones,
  parseVersion,
  repo,
} from './lib.mjs'

const current = latestTagVersion()
const prs = mergedPullRequests(current).filter((pr) => !isReleasePr(pr))

const existing = ghJson([
  'issue',
  'list',
  '--label',
  TRACKER_LABEL,
  '--state',
  'open',
  '--json',
  'number',
  '--limit',
  '1',
])?.[0]

if (!prs.length) {
  if (existing) {
    gh([
      'issue',
      'close',
      String(existing.number),
      '--comment',
      `Alles veröffentlicht – aktuelle Version **${current}**. 🎉`,
    ])
    info(`Tracker #${existing.number} geschlossen.`)
  } else {
    info('Nichts unveröffentlicht.')
  }
  process.exit(0)
}

// --- Milestones ----------------------------------------------------------------
const versionMilestones = milestones('open')
  .filter((m) => parseVersion(m.title) && compareVersions(m.title, current) > 0)
  .sort((a, b) => compareVersions(a.title, b.title))

const ready = versionMilestones.filter((m) => m.open_issues === 0 && m.closed_issues > 0 && bumpType(current, m.title))

const oldest = Math.min(...prs.map((pr) => new Date(pr.mergedAt).getTime()))
const days = Math.floor((Date.now() - oldest) / 86_400_000)

const prLines = prs.map((pr) => {
  const planned = pr.milestone || pr.issues.find((i) => i.milestone)?.milestone
  return `- #${pr.number} ${pr.title}${planned ? ` · _${planned}_` : ' · ⚠️ ohne Milestone'}`
})

const msLines = versionMilestones.map((m) => {
  const total = m.open_issues + m.closed_issues
  const state = m.open_issues === 0 && total > 0 ? '✅ bereit' : `${m.closed_issues}/${total} erledigt`
  const due = m.due_on ? ` · Ziel ${m.due_on.slice(0, 10)}` : ''
  return `- [${formatVersion(parseVersion(m.title))}](${m.html_url}) – ${state}${due}`
})

const readyHint = ready.length
  ? `> [!TIP]\n> **Release ${ready[0].title} ist bereit.** Lokal \`pnpm release ${ready[0].title}\` oder Actions → „Release vorbereiten“.\n\n`
  : ''

const body = `${readyHint}Seit **v${current}** sind ${prs.length} Änderung(en) auf \`main\`, aber noch nicht live (älteste seit ${days} Tag(en)).

### Gemergt, nicht veröffentlicht
${prLines.join('\n')}

### Geplante Versionen
${msLines.length ? msLines.join('\n') : '_Keine offenen Versions-Milestones._'}

---
_Wird automatisch aktualisiert und nach dem nächsten Release geschlossen. Release starten: \`pnpm release patch|minor|major|X.Y.Z\` oder [Actions → Release vorbereiten](https://github.com/${repo()}/actions/workflows/release-prepare.yml)._`

if (existing) {
  gh(['issue', 'edit', String(existing.number), '--body-file', '-'], { input: body })
  info(`Tracker #${existing.number} aktualisiert.`)
} else {
  gh(['label', 'create', TRACKER_LABEL, '--color', 'E99D42', '--description', 'Automatisch: unveröffentlichte Änderungen', '--force'])
  const url = gh(['issue', 'create', '--title', TRACKER_TITLE, '--label', TRACKER_LABEL, '--body-file', '-'], {
    input: body,
  })
  info(`Tracker angelegt: ${url}`)
}
