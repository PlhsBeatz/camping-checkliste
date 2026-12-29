#!/usr/bin/env node
// Müssen die CI-Checks im Deploy noch einmal laufen? (deploy.yml, Job „Version prüfen“)
//
// Nein, wenn genau dieser Code schon im gemergten PR grün getestet wurde:
//   1. Der PR-Branch enthielt den kompletten Stand von main vor dem Merge. Dann ist der von der PR-CI
//      getestete Merge-Stand gleich dem Branch-Stand.
//   2. Merge-Commit und PR-Branch haben denselben Inhalt (Git-Tree).
//   3. „Checks“ und „E2E-Smoke“ sind auf dem letzten PR-Commit fertig und grün.
// In allen anderen Fällen – auch wenn die Abfrage scheitert – laufen die Checks im Deploy.
//
// Env: GITHUB_SHA (Commit auf main), GH_TOKEN. Lokal: node scripts/release/checks-noetig.mjs <sha>
// Output: checks=true|false

import { ghJson, git, info, repo, setOutput, summary, warn } from './lib.mjs'

/** Job-Namen aus ci.yml, die im PR grün sein müssen. */
export const PFLICHT_CHECKS = ['Checks', 'E2E-Smoke']

/**
 * Reine Entscheidung ohne Netzwerk.
 * @param {{
 *   pr: number | null,
 *   behindBy: number,
 *   mergeTree: string,
 *   headTree: string,
 *   checkRuns: { name: string, status: string, conclusion: string | null }[],
 * }} stand
 * @returns {{ noetig: boolean, grund: string }}
 */
export function checksNoetig({ pr, behindBy, mergeTree, headTree, checkRuns }) {
  const ja = (grund) => ({ noetig: true, grund })
  if (!pr) return ja('Kein gemergter Pull-Request zu diesem Commit gefunden.')
  if (behindBy !== 0) return ja(`Der Branch von PR #${pr} war beim Merge nicht auf dem Stand von main.`)
  if (!mergeTree || mergeTree !== headTree) return ja(`Der Merge enthält anderen Code als PR #${pr}.`)
  for (const name of PFLICHT_CHECKS) {
    const laeufe = checkRuns.filter((c) => c.name === name)
    if (!laeufe.length) return ja(`„${name}“ lief in PR #${pr} nicht.`)
    // Streng: auch ein abgebrochener oder noch laufender zweiter Lauf zählt als „nicht grün“
    if (laeufe.some((c) => c.status !== 'completed' || c.conclusion !== 'success')) {
      return ja(`„${name}“ war in PR #${pr} nicht durchgehend grün.`)
    }
  }
  return { noetig: false, grund: `Derselbe Code wurde in PR #${pr} schon grün getestet.` }
}

function ladeStand(sha) {
  const api = (pfad) => ghJson(['api', `repos/${repo()}/${pfad}`])
  const leer = { pr: null, behindBy: -1, mergeTree: '', headTree: '', checkRuns: [] }

  const pr = api(`commits/${sha}/pulls`).find((p) => p.merged_at && p.merge_commit_sha === sha)
  if (!pr) return leer
  const head = pr.head.sha
  const vorher = git('rev-parse', `${sha}^1`)

  return {
    pr: pr.number,
    behindBy: api(`compare/${vorher}...${head}`).behind_by,
    mergeTree: api(`git/commits/${sha}`).tree.sha,
    headTree: api(`git/commits/${head}`).tree.sha,
    // Nur Läufe aus GitHub Actions – andere Apps könnten gleichnamige Checks melden
    checkRuns: api(`commits/${head}/check-runs?filter=latest&per_page=100`).check_runs.filter(
      (c) => c.app?.slug === 'github-actions'
    ),
  }
}

function main() {
  let ergebnis
  try {
    const sha = git('rev-parse', process.argv[2] || process.env.GITHUB_SHA || 'HEAD')
    ergebnis = checksNoetig(ladeStand(sha))
  } catch (e) {
    warn(`PR-Checks konnten nicht abgefragt werden: ${e.message}`)
    ergebnis = { noetig: true, grund: 'Die Checks des Pull-Requests konnten nicht abgefragt werden.' }
  }
  const folge = ergebnis.noetig ? 'Checks laufen vor dem Deploy.' : 'Checks werden nicht wiederholt.'
  info(`${ergebnis.grund} → ${folge}`)
  setOutput('checks', String(ergebnis.noetig))
  summary(`\n**Checks:** ${ergebnis.grund} ${folge}`)
}

// Nur als CLI ausführen, nicht beim Import durch den Test
if (process.argv[1]?.replace(/\\/g, '/').endsWith('scripts/release/checks-noetig.mjs')) {
  main()
}
