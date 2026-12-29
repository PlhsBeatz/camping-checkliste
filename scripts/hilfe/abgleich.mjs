#!/usr/bin/env node
// Hält das Handbuch (docs/handbuch, in der App unter /hilfe) aktuell. Warnt nur, bricht nie ab.
//
//   pnpm handbuch:abgleich           Alles seit dem letzten Release: offene PRs, veraltete Bilder
//   pnpm handbuch:abgleich --seit=2.4.0   ab einer älteren Version
//   pnpm handbuch:abgleich --pr      Nur der aktuelle Branch gegenüber origin/main (vor dem PR)
//
// In Actions (release-check.yml): normaler PR → wie --pr, Release-PR → ganzer Abgleich.
// Env dort: BASE_SHA, HEAD_REF, PR_BODY, GH_TOKEN. Regeln und Zuordnung: abgleich-regeln.mjs.

import { pathToFileURL } from 'node:url'
import { MOTIVE } from '../doku/motive.mjs'
import { git, gitSafe, graphql, info, latestTagVersion, repo, summary, warn } from '../release/lib.mjs'
import { abgleichSeitRelease, bereichText, bewertePr, kapitelDateien } from './abgleich-regeln.mjs'

const AUSWEG = '„Handbuch: nicht nötig – <Grund>“'
const zeilen = (text) => (text || '').split('\n').filter(Boolean)
// quotepath: sonst stehen Umlaute in Dateinamen als "\303\274"
const geaendert = (...bereich) => zeilen(git('-c', 'core.quotepath=false', 'diff', '--name-only', ...bereich))

/** Änderungen seit dem letzten Tag, älteste zuerst (Merge-Commit = PR). */
function aenderungenSeit(version) {
  const commits = zeilen(git('log', '--first-parent', '--reverse', '--format=%H%x09%s%x09%b%x1e', `v${version}..HEAD`).replace(/\n/g, ' ').replace(/\x1e/g, '\n'))
    .map((z) => z.trim())
    .filter(Boolean)
    .map((z) => {
      const [sha, betreff, text = ''] = z.split('\t')
      const nummer = /^Merge pull request #(\d+)/.exec(betreff) ?? /\(#(\d+)\)\s*$/.exec(betreff)
      return { sha, nummer: nummer ? Number(nummer[1]) : null, titel: betreff.startsWith('Merge ') && text.trim() ? text.trim() : betreff }
    })
  const texte = prBeschreibungen(commits.map((c) => c.nummer).filter(Boolean))
  return commits.map((c) => ({
    titel: c.nummer ? `#${c.nummer} ${c.titel.replace(/\s*\(#\d+\)\s*$/, '')}` : `${c.sha.slice(0, 7)} ${c.titel}`,
    beschreibung: texte.get(c.nummer) ?? null,
    dateien: geaendert(`${c.sha}^1`, c.sha),
  }))
}

/** Beschreibungen in einer Abfrage. Ohne GitHub-Zugang fehlen nur die Begründungen. */
function prBeschreibungen(nummern) {
  if (!nummern.length) return new Map()
  try {
    const [owner, name] = repo().split('/')
    const felder = nummern.map((n) => `p${n}: issueOrPullRequest(number: ${n}) { ... on PullRequest { number body } }`)
    const daten = graphql(
      `query($owner: String!, $name: String!) { repository(owner: $owner, name: $name) { ${felder.join('\n')} } }`,
      { owner, name }
    )
    return new Map(Object.values(daten.repository).filter((p) => p?.number).map((p) => [p.number, p.body]))
  } catch (e) {
    warn(`PR-Beschreibungen nicht lesbar, Begründungen fehlen im Abgleich: ${e.message.split('\n')[0]}`)
    return new Map()
  }
}

/** Ganzer Abgleich vor einem Release. Gibt true zurück, wenn nichts zu tun ist. */
export function releaseAbgleich(version = latestTagVersion()) {
  if (!version) {
    warn('Handbuch-Abgleich: kein Versions-Tag gefunden.')
    return false
  }
  const { offen, spaeter, begruendet, bilder } = abgleichSeitRelease(
    aenderungenSeit(version),
    MOTIVE.map((m) => m.name)
  )
  const eintrag = (a) => {
    const kapitel = kapitelDateien(a)
    return `- ${a.titel} (${bereichText(a)}${kapitel.length ? ` → ${kapitel.join(', ')}` : ''})`
  }
  const teile = [`## Handbuch-Abgleich seit v${version}`]
  if (offen.length) teile.push(`**Handbuch nicht angepasst (${offen.length}):**`, offen.map(eintrag).join('\n'))
  if (spaeter.length)
    teile.push('**Kapitel später geändert – bitte prüfen, ob es diese Änderung abdeckt:**', spaeter.map(eintrag).join('\n'))
  if (begruendet.length)
    teile.push('**Nicht nötig laut PR:**', begruendet.map((a) => `- ${a.titel}: ${a.grund}`).join('\n'))
  if (bilder.length)
    teile.push(
      `**Vielleicht veraltete Bilder (${bilder.length})** – Anleitung in scripts/doku/README.md:`,
      `\`node scripts/doku/screenshots.mjs ${bilder.join(' ')}\``
    )
  const fertig = !offen.length && !bilder.length
  if (fertig) teile.push('Keine offenen Punkte.')

  const text = teile.join('\n\n')
  info(`\n${text}\n`)
  summary(text)
  if (!fertig)
    warn(`Handbuch-Abgleich: ${offen.length} Änderung(en) ohne Handbuch, ${bilder.length} vielleicht veraltete Bilder.`)
  return fertig
}

/** Einzelner PR bzw. Branch. */
function prAbgleich() {
  // In Actions ist HEAD der Probe-Merge: erster Elternteil = Zielbranch. Lokal zählt auch noch nicht Committetes.
  const imMerge = process.env.BASE_SHA && gitSafe('rev-parse', '-q', '--verify', 'HEAD^2')
  const dateien = imMerge
    ? geaendert('HEAD^1', 'HEAD')
    : [
        ...geaendert(git('merge-base', process.env.BASE_SHA || 'origin/main', 'HEAD')),
        ...zeilen(git('-c', 'core.quotepath=false', 'ls-files', '--others', '--exclude-standard')),
      ]
  const b = bewertePr({ dateien, beschreibung: process.env.PR_BODY })
  const kapitel = kapitelDateien(b)
  const meldung = {
    'keine-oberflaeche': 'Keine sichtbare Änderung, Handbuch nicht betroffen.',
    'handbuch-geaendert': 'Handbuch wurde mit angepasst.',
    begruendet: `Handbuch nicht nötig: ${b.grund}`,
    fehlt:
      `Oberfläche geändert (${bereichText(b)}), Handbuch nicht. ` +
      `Bitte ${kapitel.length ? kapitel.join(', ') : 'docs/handbuch'} prüfen ` +
      `oder in die PR-Beschreibung eine Zeile ${AUSWEG} schreiben.`,
  }[b.status]
  if (b.status === 'fehlt') warn(meldung)
  else info(meldung)
  summary(`## Handbuch\n\n${b.status === 'fehlt' ? '⚠️ ' : ''}${meldung}`)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const nurPr = process.argv.includes('--pr') || (process.env.BASE_SHA && !process.env.HEAD_REF?.startsWith('release/'))
    if (nurPr) prAbgleich()
    else releaseAbgleich(process.argv.find((a) => a.startsWith('--seit='))?.slice('--seit='.length))
  } catch (e) {
    warn(`Handbuch-Abgleich nicht möglich: ${e.message.split('\n')[0]}`)
  }
}
