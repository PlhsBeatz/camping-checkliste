import { describe, expect, it } from 'vitest'
import { roadmapEintraege } from '@/lib/github-feedback'
import { geplanteVersion, teilVonIssues } from '../../../scripts/release/lib.mjs'

type Eintrag = Parameters<typeof roadmapEintraege>[0][number]

const issue = (number: number, extra: Partial<Eintrag> = {}): Eintrag => ({
  number,
  title: `Issue ${number}`,
  state: 'open',
  labels: [],
  milestone: { number: 1, title: '2.9.0' },
  ...extra,
})
const pr = (number: number, title: string, extra: Partial<Eintrag> = {}): Eintrag =>
  issue(number, { title, state: 'closed', pull_request: { merged_at: '2026-12-30T10:00:00Z' }, ...extra })
const offen = { state: 'open', pull_request: { merged_at: null } } as const

const nummern = (eintraege: Eintrag[]) => roadmapEintraege(eintraege, false).map((e) => e.issueNumber)

describe('roadmapEintraege', () => {
  it('zeigt je Änderung einen Eintrag (Stand 2.9.0)', () => {
    const eintraege = [
      pr(590, 'feat(meldungen): keine Browser-Fenster mehr', { ...offen, body: 'Closes #582' }),
      pr(588, 'feat(meldungen): Erfolge unten in Grün', { body: 'Erster Teil von #582. Baut auf #586 auf.' }),
      issue(587),
      pr(586, 'feat(wartung): Seite neu aufgebaut'),
      issue(582),
    ]
    expect(nummern(eintraege)).toEqual([582, 587, 586])
  })

  it('blendet PRs mit Issue-Nummer im Titel aus', () => {
    expect(nummern([issue(508), pr(513, 'feat(campingplaetze): Randspalte (#508)')])).toEqual([508])
  })

  it('zeigt PRs, deren genanntes Issue nicht zu dieser Version gehört', () => {
    const eintraege = [issue(58), pr(513, 'fix: Randspalte (#508)', { body: 'siehe anderes/repo#58' })]
    expect(nummern(eintraege)).toEqual([58, 513])
  })

  it.each([
    ['Release-PR', pr(1, 'Release 2.9.0')],
    ['ungemergt geschlossen', pr(1, 'feat: Verworfen', { pull_request: { merged_at: null } })],
    ['technisch', pr(1, 'chore(deps): Pakete aktualisiert')],
    ['technisch mit Bruch', pr(1, 'refactor(db)!: Module getrennt')],
  ])('blendet aus: %s', (_fall, eintrag) => {
    expect(nummern([eintrag])).toEqual([])
  })

  it('macht PR-Titel lesbar und leitet den Typ ab', () => {
    const [neu, fehler, ohne] = roadmapEintraege(
      [
        pr(1, 'feat(wartung): übersichtlichere Seite (#99, Teil 1)'),
        pr(2, 'fix: Filter bleibt erhalten'),
        pr(3, 'Ohne Präfix', { labels: [{ name: 'bug' }] }),
      ],
      false
    )
    expect(neu).toMatchObject({ title: 'Übersichtlichere Seite', type: 'enhancement' })
    expect(fehler).toMatchObject({ title: 'Filter bleibt erhalten', type: 'bug' })
    expect(ohne).toMatchObject({ title: 'Ohne Präfix', type: 'bug' })
  })

  it('leitet den Status der PRs ab', () => {
    const label = (eintrag: Eintrag, released = false) => roadmapEintraege([eintrag], released)[0]?.statusLabel
    expect(label(pr(1, 'feat: A', offen))).toBe('In Arbeit')
    expect(label(pr(1, 'feat: A', { ...offen, labels: [{ name: 'staging' }] }))).toBe('In Test')
    expect(label(pr(1, 'feat: A', { labels: [{ name: 'staging' }] }))).toBe('Fertig')
    expect(label(pr(1, 'feat: A'), true)).toBe('Veröffentlicht')
  })
})

describe('Zuordnung in der Release-Prüfung', () => {
  it.each([
    ['Erster Teil von #582 (Abschnitte 1 und 2). Baut auf #586 auf.', [582]],
    ['Teil 2 von #582', [582]],
    ['Erst nach #585 mergen.', []],
  ])('liest „%s“', (body, erwartet) => {
    expect(teilVonIssues({ title: 'feat: A', body })).toEqual(erwartet)
  })

  it('liest Nummern im Titel, auch ohne Beschreibung', () => {
    expect(teilVonIssues({ title: 'feat(heute): Kacheln (#508, #505)', body: null })).toEqual([508, 505])
  })

  it('nimmt den eigenen Milestone vor dem des Issues', () => {
    const teilVon = [{ number: 582, milestone: '2.9.0' }]
    expect(geplanteVersion({ milestone: null, issues: [], teilVon })).toBe('2.9.0')
    expect(geplanteVersion({ milestone: '2.8.1', issues: [], teilVon })).toBe('2.8.1')
    expect(geplanteVersion({ milestone: null, issues: [], teilVon: [] })).toBeNull()
  })
})
