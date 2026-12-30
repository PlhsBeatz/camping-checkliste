import { describe, expect, it } from 'vitest'
import { ruhendeEintraege, verschmelzeEinklappListe } from '../einklapp-liste'

const key = (s: string) => s
const liste = (...items: string[]) => ruhendeEintraege(items, key)
const kurz = (eintraege: { key: string; bewegung: string | null }[]) =>
  eintraege.map((e) => (e.bewegung ? `${e.key}:${e.bewegung}` : e.key))

describe('verschmelzeEinklappListe', () => {
  it('hält verschwundene Einträge an ihrer Stelle', () => {
    expect(kurz(verschmelzeEinklappListe(liste('a', 'b', 'c'), ['a', 'c'], key))).toEqual(['a', 'b:zu', 'c'])
    expect(kurz(verschmelzeEinklappListe(liste('a', 'b', 'c'), ['c'], key))).toEqual(['a:zu', 'b:zu', 'c'])
    expect(kurz(verschmelzeEinklappListe(liste('a'), [], key))).toEqual(['a:zu'])
  })

  it('klappt neue Einträge auf', () => {
    expect(kurz(verschmelzeEinklappListe(liste('a', 'b'), ['b', 'c'], key))).toEqual(['a:zu', 'b', 'c:auf'])
  })

  it('klappt einen gerade gehenden Eintrag nach „Rückgängig“ wieder auf, ohne ihn zu verdoppeln', () => {
    const gehend = verschmelzeEinklappListe(liste('a', 'b'), ['b'], key)
    expect(kurz(verschmelzeEinklappListe(gehend, ['a', 'b'], key))).toEqual(['a:auf', 'b'])
  })

  it('behält gehende Einträge bei einer weiteren Änderung', () => {
    const gehend = verschmelzeEinklappListe(liste('a', 'b', 'c'), ['b', 'c'], key)
    expect(kurz(verschmelzeEinklappListe(gehend, ['c'], key))).toEqual(['a:zu', 'b:zu', 'c'])
  })

  it('übernimmt geänderte Daten ohne Bewegung', () => {
    const alt = ruhendeEintraege([{ id: '1', n: 1 }], (i) => i.id)
    const neu = verschmelzeEinklappListe(alt, [{ id: '1', n: 2 }], (i) => i.id)
    expect(neu).toEqual([{ key: '1', item: { id: '1', n: 2 }, bewegung: null }])
  })
})
