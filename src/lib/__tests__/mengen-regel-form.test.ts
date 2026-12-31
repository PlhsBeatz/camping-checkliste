import { describe, expect, it } from 'vitest'
import { berechneAnzahl, type MengenRegel } from '@/lib/packing-quantity'
import {
  bereinigeRegel,
  ersteStufeAbTage,
  kindWeichtAb,
  mengenSchritt,
  mitKinderwerten,
  rechenWerte,
  zerlegeMenge,
  type RechenRegel,
} from '@/lib/mengen-regel-form'

const waesche: RechenRegel = { typ: 'pro_tag', proTag: 1, reserve: 2, max: 16, kind: { reserve: 3, max: 17 } }

describe('zerlegeMenge', () => {
  it('teilt in Grundmenge, Reserve und Abgeschnittenes', () => {
    expect(zerlegeMenge(waesche, 7, false)).toEqual({ grund: 7, reserve: 2, abgeschnitten: 0, gesamt: 9 })
    expect(zerlegeMenge(waesche, 21, false)).toEqual({ grund: 16, reserve: 0, abgeschnitten: 7, gesamt: 16 })
    expect(zerlegeMenge(waesche, 14, true)).toEqual({ grund: 14, reserve: 3, abgeschnitten: 0, gesamt: 17 })
  })

  it('ergibt für jede Regel dieselbe Menge wie berechneAnzahl', () => {
    const regeln: MengenRegel[] = [
      waesche,
      { typ: 'pro_tag', proTag: 0.5, reserve: 0 },
      { typ: 'pro_tag', proTag: 1, reserve: 0, max: 7, kind: { reserve: 2 } },
      { typ: 'pro_n_tage', n: 3, reserve: 1, max: 4 },
      { typ: 'pro_woche', proWoche: 2, reserve: 1, kind: { max: 3 } },
      { typ: 'schwellwert', stufen: [{ abTage: 0, menge: 0 }, { abTage: 7, menge: 1 }] },
      { typ: 'fest', anzahl: 2, kind: { anzahl: 1 } },
    ]
    for (const regel of regeln)
      for (const tage of [1, 3, 7, 10, 14, 21, 40])
        for (const kind of [false, true]) {
          const teile = zerlegeMenge(regel, tage, kind)
          expect(teile.gesamt).toBe(berechneAnzahl(regel, tage, kind))
          expect(teile.grund + teile.reserve).toBe(teile.gesamt)
          expect(teile.abgeschnitten).toBeGreaterThanOrEqual(0)
        }
  })
})

describe('mengenSchritt', () => {
  it('zählt pro Tag in halben Schritten und nie unter einen halben', () => {
    const halb = mengenSchritt(waesche, 'grund', -1, false)
    expect(rechenWerte(halb, false).grund).toBe(0.5)
    expect(rechenWerte(mengenSchritt(halb, 'grund', -1, false), false).grund).toBe(0.5)
  })

  it('hebt einen sehr kleinen gespeicherten Wert beim Verringern nicht an', () => {
    const regel: RechenRegel = { typ: 'pro_tag', proTag: 0.25, reserve: 0 }
    expect(rechenWerte(mengenSchritt(regel, 'grund', -1, false), false).grund).toBe(0.25)
  })

  it('hebt die Höchstmenge unter 1 auf und beginnt danach bei 14 Tagen', () => {
    const ohne = mengenSchritt({ typ: 'pro_tag', proTag: 1, reserve: 2, max: 1 }, 'max', -1, false)
    expect(ohne).toEqual({ typ: 'pro_tag', proTag: 1, reserve: 2 })
    expect(rechenWerte(mengenSchritt(ohne, 'max', 1, false), false).max).toBe(16)
  })

  it('entfernt einen Kinderwert, der wieder dem der Erwachsenen entspricht', () => {
    const gleich = mengenSchritt(waesche, 'reserve', -1, true)
    expect(kindWeichtAb(gleich, 'reserve')).toBe(false)
    expect(gleich.kind).toEqual({ max: 17 })
    expect(gleich.reserve).toBe(2)
  })
})

describe('Kinderwerte', () => {
  it('übernimmt beim Einschalten die Werte der Erwachsenen', () => {
    expect(mitKinderwerten({ typ: 'fest', anzahl: 2 }, true)).toEqual({ typ: 'fest', anzahl: 2, kind: { anzahl: 2 } })
    expect(mitKinderwerten({ typ: 'pro_woche', proWoche: 1 }, true).kind).toEqual({})
    expect(mitKinderwerten(waesche, false).kind).toBeUndefined()
  })

  it('speichert keinen leeren Kinder-Block', () => {
    expect(bereinigeRegel({ typ: 'pro_woche', proWoche: 1, kind: {} })).toEqual({ typ: 'pro_woche', proWoche: 1 })
    expect(bereinigeRegel(waesche)).toBe(waesche)
    expect(bereinigeRegel(null)).toBeNull()
  })
})

it('nennt die erste Stufe mit Menge', () => {
  expect(ersteStufeAbTage([{ abTage: 0, menge: 0 }, { abTage: 14, menge: 2 }, { abTage: 7, menge: 1 }])).toBe(7)
  expect(ersteStufeAbTage([{ abTage: 0, menge: 0 }])).toBeNull()
})
