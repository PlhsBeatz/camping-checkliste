import { describe, expect, it } from 'vitest'
import { checksNoetig } from '../../../scripts/release/checks-noetig.mjs'
import { bewerteHealth } from '../../../scripts/release/health-check.mjs'

const gruen = (name: string) => ({ name, status: 'completed', conclusion: 'success' as string | null })
const stand = {
  pr: 553,
  behindBy: 0,
  mergeTree: 'abc',
  headTree: 'abc',
  checkRuns: [gruen('Checks'), gruen('E2E-Smoke'), gruen('Release-Prüfung')],
}

describe('checksNoetig', () => {
  it('überspringt die Checks, wenn derselbe Code im PR grün war', () => {
    expect(checksNoetig(stand).noetig).toBe(false)
  })

  it.each([
    ['kein PR', { pr: null }],
    ['Branch nicht aktuell', { behindBy: 1 }],
    ['anderer Inhalt', { headTree: 'def' }],
    ['Inhalt unbekannt', { mergeTree: '', headTree: '' }],
    ['E2E fehlt', { checkRuns: [gruen('Checks')] }],
    ['E2E rot', { checkRuns: [gruen('Checks'), { ...gruen('E2E-Smoke'), conclusion: 'failure' }] }],
    ['E2E übersprungen', { checkRuns: [gruen('Checks'), { ...gruen('E2E-Smoke'), conclusion: 'skipped' }] }],
    [
      'E2E läuft noch',
      { checkRuns: [gruen('Checks'), { name: 'E2E-Smoke', status: 'in_progress', conclusion: null }] },
    ],
    [
      'ein zweiter E2E-Lauf ist rot',
      { checkRuns: [...stand.checkRuns, { ...gruen('E2E-Smoke'), conclusion: 'failure' }] },
    ],
  ])('verlangt die Checks: %s', (_fall, abweichung) => {
    expect(checksNoetig({ ...stand, ...abweichung }).noetig).toBe(true)
  })
})

describe('bewerteHealth', () => {
  const body = { ok: true, db: true, build: 'a1b2c3d' }

  it('ist nur mit neuem Build und Datenbank erfolgreich', () => {
    expect(bewerteHealth({ status: 200, body }, 'a1b2c3d').ergebnis).toBe('ok')
  })

  it.each([
    ['alter Build', { status: 200, body: { ...body, build: '0000000' } }],
    ['Build fehlt', { status: 200, body: { ok: true, db: true } }],
    ['Datenbank fehlt', { status: 503, body: { ok: false, db: false } }],
    ['kein JSON', { status: 200, body: null }],
    ['Serverfehler', { status: 500, body: null }],
  ])('wartet weiter: %s', (_fall, antwort) => {
    expect(bewerteHealth(antwort, 'a1b2c3d').ergebnis).toBe('warten')
  })

  it('erkennt die Browser-Prüfung von Cloudflare', () => {
    expect(bewerteHealth({ status: 403, challenge: true, body: null }, 'a1b2c3d').ergebnis).toBe('blockiert')
  })
})
