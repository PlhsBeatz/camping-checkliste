import { describe, expect, it } from 'vitest'
import {
  berechneAnzahl,
  berechneReiseTage,
  istKind,
  parseRegel,
  regelKurzLabel,
  regelToStandardAnzahl,
  serializeRegel,
  type MengenRegel,
} from '@/lib/packing-quantity'

describe('berechneReiseTage', () => {
  it('zählt Übernachtungen (Ende − Start)', () => {
    expect(berechneReiseTage({ startdatum: '2026-07-01', enddatum: '2026-07-08' })).toBe(7)
  })

  it('bevorzugt das Abfahrtsdatum vor dem Startdatum', () => {
    expect(
      berechneReiseTage({ startdatum: '2026-07-02', abfahrtdatum: '2026-07-01', enddatum: '2026-07-08' })
    ).toBe(7)
  })

  it('ignoriert Zeitkomponenten in DB-Strings', () => {
    expect(
      berechneReiseTage({ startdatum: '2026-07-01 23:59:59', enddatum: '2026-07-03T00:00:00' })
    ).toBe(2)
  })

  it('liefert mindestens 1 Tag (gleicher Tag, fehlendes oder ungültiges Ende)', () => {
    expect(berechneReiseTage({ startdatum: '2026-07-01', enddatum: '2026-07-01' })).toBe(1)
    expect(berechneReiseTage({ startdatum: '2026-07-01', enddatum: null })).toBe(1)
    expect(berechneReiseTage({ startdatum: 'kaputt', enddatum: 'auch kaputt' })).toBe(1)
  })

  it('wird bei Ende vor Start nicht negativ', () => {
    expect(berechneReiseTage({ startdatum: '2026-07-10', enddatum: '2026-07-01' })).toBe(1)
  })
})

describe('istKind', () => {
  it('erkennt den Personentyp', () => {
    expect(istKind({ personentyp: 'kind' })).toBe(true)
    expect(istKind({ personentyp: 'erwachsen' })).toBe(false)
  })

  it('fällt auf die Nutzerrolle zurück', () => {
    expect(istKind({ user_role: 'kind' })).toBe(true)
    expect(istKind({ personentyp: null, user_role: 'admin' })).toBe(false)
  })
})

describe('berechneAnzahl', () => {
  it('liefert 0 ohne Regel', () => {
    expect(berechneAnzahl(null, 7, false)).toBe(0)
  })

  it('fest: mit Kind-Override', () => {
    const regel: MengenRegel = { typ: 'fest', anzahl: 2, kind: { anzahl: 1 } }
    expect(berechneAnzahl(regel, 10, false)).toBe(2)
    expect(berechneAnzahl(regel, 10, true)).toBe(1)
  })

  it('pro_tag: rundet auf, addiert Reserve und kappt bei max', () => {
    const regel: MengenRegel = { typ: 'pro_tag', proTag: 0.5, reserve: 1, max: 5 }
    expect(berechneAnzahl(regel, 3, false)).toBe(3) // ceil(1.5) = 2, + 1 Reserve
    expect(berechneAnzahl(regel, 20, false)).toBe(5)
  })

  it('pro_tag: Kind-Felder überschreiben nur, was gesetzt ist', () => {
    const regel: MengenRegel = { typ: 'pro_tag', proTag: 1, reserve: 2, kind: { proTag: 2 } }
    expect(berechneAnzahl(regel, 4, true)).toBe(10)
    expect(berechneAnzahl(regel, 4, false)).toBe(6)
  })

  it('pro_n_tage: 1 Stück je angefangene N Tage', () => {
    expect(berechneAnzahl({ typ: 'pro_n_tage', n: 3 }, 7, false)).toBe(3)
    expect(berechneAnzahl({ typ: 'pro_n_tage', n: 0 }, 7, false)).toBe(0)
  })

  it('pro_woche: je angefangene Woche', () => {
    const regel: MengenRegel = { typ: 'pro_woche', proWoche: 2, reserve: 1 }
    expect(berechneAnzahl(regel, 7, false)).toBe(3)
    expect(berechneAnzahl(regel, 8, false)).toBe(5)
  })

  it('schwellwert: höchste passende Stufe gewinnt, unabhängig von der Reihenfolge', () => {
    const regel: MengenRegel = {
      typ: 'schwellwert',
      stufen: [
        { abTage: 14, menge: 3 },
        { abTage: 1, menge: 1 },
        { abTage: 7, menge: 2 },
      ],
    }
    expect(berechneAnzahl(regel, 3, false)).toBe(1)
    expect(berechneAnzahl(regel, 7, false)).toBe(2)
    expect(berechneAnzahl(regel, 30, false)).toBe(3)
  })

  it('schwellwert: keine passende Stufe → 0', () => {
    expect(berechneAnzahl({ typ: 'schwellwert', stufen: [{ abTage: 5, menge: 2 }] }, 2, false)).toBe(0)
  })
})

describe('Regel-Serialisierung', () => {
  it('Roundtrip über JSON', () => {
    const regel: MengenRegel = { typ: 'pro_tag', proTag: 1, reserve: 0 }
    expect(parseRegel(serializeRegel(regel))).toEqual(regel)
  })

  it('verwirft leere, kaputte und unbekannte Werte', () => {
    expect(serializeRegel(null)).toBeNull()
    expect(parseRegel(null)).toBeNull()
    expect(parseRegel('{kaputt')).toBeNull()
    expect(parseRegel('{"typ":"unbekannt"}')).toBeNull()
    expect(parseRegel('42')).toBeNull()
  })
})

describe('regelToStandardAnzahl / regelKurzLabel', () => {
  it('nutzt 7 Tage für variable Regeln und den Fallback ohne Regel', () => {
    expect(regelToStandardAnzahl(null, 4)).toBe(4)
    expect(regelToStandardAnzahl({ typ: 'fest', anzahl: 0 })).toBe(0)
    expect(regelToStandardAnzahl({ typ: 'pro_tag', proTag: 1, reserve: 1 })).toBe(8)
    expect(regelToStandardAnzahl({ typ: 'pro_n_tage', n: 100 })).toBe(1)
  })

  it('beschreibt die Regel lesbar', () => {
    expect(regelKurzLabel({ typ: 'pro_tag', proTag: 1, reserve: 2, max: 9 })).toBe(
      'Pro Tag 1 +2 Reserve (max 9)'
    )
    expect(regelKurzLabel(null)).toBe('')
  })
})
