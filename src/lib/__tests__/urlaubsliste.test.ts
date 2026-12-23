import { describe, expect, it } from 'vitest'
import type { UrlaubCampingplatz, Vacation } from '@/lib/db/types'
import {
  buchungsstatusGesamt,
  gliedereUrlaube,
  lageImJahr,
  platzHeute,
  reiseStatistik,
  reisetag,
  tageBisAbfahrt,
} from '@/lib/urlaubsliste'

const v = (id: string, startdatum: string, enddatum: string, abfahrtdatum: string | null = null) =>
  ({ id, startdatum, enddatum, abfahrtdatum }) as Vacation
const p = (id: string, von: string | null, bis: string | null, buchungsstatus: string | null = null) =>
  ({ id, aufenthalt_von: von, aufenthalt_bis: bis, buchungsstatus }) as UrlaubCampingplatz

const HEUTE = '2026-12-22'

describe('gliedereUrlaube', () => {
  it('trennt nächsten, weitere und vergangene Urlaube je Jahr', () => {
    const g = gliedereUrlaube(
      [
        v('sommer', '2027-07-31', '2027-08-21'),
        v('winter', '2027-02-05', '2027-02-07'),
        v('herbst26', '2026-10-17', '2026-10-24'),
        v('sommer26', '2026-07-25', '2026-08-15'),
        v('ostern25', '2025-04-18', '2025-04-24'),
      ],
      HEUTE
    )
    expect(g.naechster?.id).toBe('winter')
    expect(g.danach.map((x) => x.id)).toEqual(['sommer'])
    expect(g.jahre.map((j) => [j.jahr, j.naechte, j.urlaube.map((x) => x.id)])).toEqual([
      [2026, 28, ['herbst26', 'sommer26']],
      [2025, 6, ['ostern25']],
    ])
    expect(g.anzahl).toEqual({ laufend: 0, geplant: 2, vergangen: 3 })
  })

  it('zeigt den laufenden Urlaub zuerst, auch am letzten Tag und ab der Abfahrt', () => {
    expect(gliedereUrlaube([v('a', '2026-12-15', HEUTE)], HEUTE).anzahl.laufend).toBe(1)
    expect(gliedereUrlaube([v('a', '2026-12-15', '2026-12-21')], HEUTE).naechster).toBeNull()
    const g = gliedereUrlaube([v('spaeter', '2026-12-24', '2026-12-27'), v('los', '2026-12-23', '2026-12-26', HEUTE)], HEUTE)
    expect(g.naechster?.id).toBe('los')
    expect(g.anzahl).toEqual({ laufend: 1, geplant: 1, vergangen: 0 })
  })

  it('kommt mit einer leeren Liste zurecht', () => {
    expect(gliedereUrlaube([], HEUTE)).toMatchObject({ naechster: null, danach: [], jahre: [] })
  })
})

describe('Tage', () => {
  it('zählt bis zur Abfahrt, nicht bis zum ersten Urlaubstag', () => {
    expect(tageBisAbfahrt(v('a', '2027-02-05', '2027-02-07'), HEUTE)).toBe(45)
    expect(tageBisAbfahrt(v('a', '2027-02-05', '2027-02-07', '2027-02-04'), HEUTE)).toBe(44)
  })

  it('nennt den Reisetag', () => {
    const ostern = v('a', '2027-03-26', '2027-04-03', '2027-03-25')
    expect(reisetag(ostern, '2027-03-29')).toEqual({ tag: 4, gesamt: 9 })
    expect(reisetag(ostern, '2027-03-25')).toBeNull()
  })
})

describe('lageImJahr', () => {
  it('beginnt am 1. Januar bei 0 und kappt über Silvester', () => {
    expect(lageImJahr(v('a', '2026-01-01', '2026-01-03')).links).toBe(0)
    const silvester = lageImJahr(v('b', '2026-12-28', '2027-01-03'))
    expect(silvester.links + silvester.breite).toBeCloseTo(100)
  })
})

describe('buchungsstatusGesamt', () => {
  it('nennt den dringlichsten Status', () => {
    expect(buchungsstatusGesamt([p('a', null, null, 'gebucht'), p('b', null, null, 'angefragt')])).toBe('angefragt')
    expect(buchungsstatusGesamt([p('a', null, null, 'gebucht'), p('b', null, null)])).toBeNull()
    expect(buchungsstatusGesamt([p('a', null, null, 'storniert'), p('b', null, null)])).toBe('storniert')
  })
})

describe('reiseStatistik', () => {
  const ort = (id: string, land: string) => ({ id, name: `Platz ${id}`, land })
  const urlaube = [
    v('a', '2026-07-25', '2026-08-15'),
    v('b', '2025-08-02', '2025-08-16'),
    v('c', '2024-05-01', '2024-05-04'),
  ]

  it('zählt Reisen, Nächte, Plätze und Länder', () => {
    const s = reiseStatistik(urlaube, {
      // Derselbe Platz zweimal in einer Reise zählt einmal
      a: [ort('1', 'Frankreich'), ort('2', 'Frankreich'), ort('1', 'Frankreich')],
      b: [ort('3', 'Deutschland'), ort('1', 'Frankreich')],
    })
    expect(s).toMatchObject({ reisen: 3, naechte: 38, anzahlPlaetze: 3 })
    expect(s.laender).toEqual([
      { land: 'Frankreich', anzahl: 2 },
      { land: 'Deutschland', anzahl: 1 },
    ])
    expect(s.stammplatz).toEqual({ name: 'Platz 1', anzahl: 2 })
    expect(s.laengste?.vacation.id).toBe('a')
  })

  it('nennt einen Stammplatz erst ab zwei Reisen', () => {
    expect(reiseStatistik(urlaube, { a: [ort('1', 'Frankreich')] }).stammplatz).toBeNull()
    expect(reiseStatistik([], {})).toMatchObject({ reisen: 0, laengste: null, stammplatz: null })
  })
})

describe('platzHeute', () => {
  it('nimmt am Wechseltag den neuen Platz', () => {
    const plaetze = [p('a', '2027-07-31', '2027-08-07'), p('b', '2027-08-07', '2027-08-14'), p('c', null, null)]
    expect(platzHeute(plaetze, '2027-08-07')?.id).toBe('b')
    expect(platzHeute(plaetze, '2027-08-03')?.id).toBe('a')
    expect(platzHeute(plaetze, '2027-09-01')).toBeNull()
  })
})
