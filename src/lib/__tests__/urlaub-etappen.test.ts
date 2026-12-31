import { describe, expect, it } from 'vitest'
import { berechneEtappen } from '@/lib/urlaub-etappen'

const s = (key: string, startDatum: string, endDatum: string) => ({ key, startDatum, endDatum })

describe('berechneEtappen', () => {
  it('teilt den Urlaub auf Stationen und Lücken auf', () => {
    const e = berechneEtappen([
      s('a', '2026-07-18', '2026-07-19'),
      s('b', '2026-07-19', '2026-08-07'),
      s('c', '2026-08-08', '2026-08-09'),
    ])
    expect(e.naechte).toBe(22)
    expect(e.abschnitte).toEqual([
      { typ: 'station', key: 'a', nr: 1, naechte: 1 },
      { typ: 'station', key: 'b', nr: 2, naechte: 19 },
      { typ: 'luecke', vorKey: 'c', naechte: 1 },
      { typ: 'station', key: 'c', nr: 3, naechte: 1 },
    ])
    expect(e.hinweise.get('c')).toEqual({ art: 'luecke', naechte: 1 })
  })

  it('meldet Überschneidungen, auch mit einem länger dauernden früheren Aufenthalt', () => {
    const e = berechneEtappen([
      s('a', '2026-07-01', '2026-07-10'),
      s('b', '2026-07-03', '2026-07-05'),
      s('c', '2026-07-08', '2026-07-12'),
    ])
    expect([...e.hinweise.values()].map((h) => h.art)).toEqual(['ueberlappung', 'ueberlappung'])
    expect(e.naechte).toBe(11)
  })

  it('lässt Stationen ohne Datum aus dem Balken, zählt sie aber mit', () => {
    const e = berechneEtappen([s('a', '2026-07-01', '2026-07-03'), s('b', '', '')])
    expect(e.abschnitte).toHaveLength(1)
    expect(berechneEtappen([s('x', '', '')])).toMatchObject({ start: '', ende: '', naechte: 0 })
  })

  it('zählt über die Zeitumstellung richtig', () => {
    expect(berechneEtappen([s('a', '2026-03-28', '2026-03-30')]).naechte).toBe(2)
  })
})
