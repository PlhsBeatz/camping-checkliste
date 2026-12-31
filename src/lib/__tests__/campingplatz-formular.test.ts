import { describe, expect, it } from 'vitest'
import type { CampingplatzAddressResolve } from '@/components/campingplatz-address-autocomplete'
import {
  abweichungenAusOrt,
  abweichungenAusVorschlag,
  fehlendesPflichtfeld,
  istAusgeblendeterLiebling,
  leeresFormular,
  mischeAbweichungen,
  mitFundstelle,
  mitNeuenWerten,
  mitOrt,
  speicherFelder,
  VORHABEN,
  vorhabenAus,
  vorhabenFelder,
} from '@/lib/campingplatz-formular'

const form = {
  ...leeresFormular(),
  name: 'Seecamping',
  adresse: 'Uferweg 1, 78462 Konstanz',
  ort: 'Konstanz',
  telefon: '07531 1',
  lat: 47.6,
  lng: 9.1,
  google_place_id: 'alt',
}
const ort: CampingplatzAddressResolve = {
  placeName: 'Seecamping',
  address: 'Uferweg 2, 78462 Konstanz',
  lat: 48,
  lng: 10,
  ort: 'Konstanz',
  bundesland: null,
  land: 'DE',
  telefon: '07531 2',
  googlePlaceId: 'neu',
}
const fundstelle = { google_place_id: 'neu', lat: 48, lng: 10 }

describe('Für kommende Urlaube', () => {
  it('lässt sich speichern und wieder lesen', () => {
    for (const v of VORHABEN) expect(vorhabenAus(vorhabenFelder(v))).toBe(v)
  })

  it('erkennt ausgeblendete Favoriten aus dem Altbestand', () => {
    const alt = { top_favorit: true, aufwunschliste: false }
    expect(istAusgeblendeterLiebling(alt)).toBe(true)
    expect(vorhabenAus(alt)).toBe('liebling')
    expect(vorhabenFelder('liebling')).toEqual({ top_favorit: true, aufwunschliste: true })
    expect(istAusgeblendeterLiebling({ top_favorit: true })).toBe(false)
    expect(istAusgeblendeterLiebling(null)).toBe(false)
  })
})

describe('Abweichungen', () => {
  it('vergleicht einen anderen Google-Eintrag, statt zu überschreiben', () => {
    const abw = abweichungenAusOrt(form, ort)
    expect(abw.map((a) => a.field)).toEqual(['adresse', 'telefon'])
    expect(abw[1]).toEqual({ field: 'telefon', bisher: '07531 1', neu: '07531 2' })
    expect(mitNeuenWerten(form, abw).telefon).toBe('07531 2')
  })

  it('behält die Zeilen der Öffnungszeiten', () => {
    const zeiten = 'Montag: 08:00–20:00 Uhr\nDienstag: 08:00–20:00 Uhr'
    const abw = abweichungenAusOrt(form, { ...ort, oeffnungszeiten: zeiten })
    expect(abw.find((a) => a.field === 'oeffnungszeiten')?.neu).toBe(zeiten)
  })

  it('lässt weg, was schon im Formular steht', () => {
    expect(
      abweichungenAusVorschlag(form, [
        { field: 'ort', proposed: 'Konstanz' },
        { field: 'telefon', proposed: '' },
      ])
    ).toEqual([{ field: 'telefon', bisher: '07531 1', neu: '' }])
  })

  it('behält beim zweiten Fund den ursprünglichen Wert', () => {
    const erst = { field: 'telefon', bisher: 'a', neu: 'b' } as const
    const name = { field: 'name', bisher: 'x', neu: 'y' } as const
    expect(mischeAbweichungen([erst, name], [{ field: 'telefon', bisher: 'b', neu: 'c' }])).toEqual([
      name,
      { field: 'telefon', bisher: 'a', neu: 'c' },
    ])
  })
})

describe('Fundstelle', () => {
  const abw = abweichungenAusOrt(form, ort)

  it('bleibt beim alten Eintrag, wenn nur Bisheriges gewählt ist', () => {
    expect(mitFundstelle(form, abw, fundstelle)).toBe(form)
  })

  it('übernimmt die Lage nur zusammen mit der Adresse', () => {
    const nurTelefon = mitFundstelle({ ...form, telefon: '07531 2' }, abw, fundstelle)
    expect(nurTelefon).toMatchObject({ google_place_id: 'neu', lat: 47.6, lng: 9.1 })
    expect(mitFundstelle(mitNeuenWerten(form, abw), abw, fundstelle)).toMatchObject({ lat: 48, lng: 10 })
  })

  it('verknüpft auch ohne Abweichung', () => {
    expect(mitFundstelle(form, [], fundstelle)).toMatchObject({ google_place_id: 'neu', lat: 48, lng: 10 })
  })
})

describe('Neuer Platz aus Google', () => {
  const ohneTelefon = { ...ort, telefon: null }

  it('ergänzt von Hand Eingetragenes', () => {
    expect(mitOrt(form, ohneTelefon, false).telefon).toBe('07531 1')
  })

  it('räumt beim Wechsel die Angaben des vorigen Eintrags weg', () => {
    const next = mitOrt({ ...form, platzplan_url: 'https://alt.example/plan.pdf' }, ohneTelefon, true)
    expect(next).toMatchObject({ telefon: '', platzplan_url: '', adresse: 'Uferweg 2, 78462 Konstanz' })
  })
})

it('meldet das erste fehlende Pflichtfeld und speichert Leeres als null', () => {
  expect(fehlendesPflichtfeld(leeresFormular())).toBe('name')
  expect(fehlendesPflichtfeld({ ...form, ort: ' ' })).toBe('ort')
  expect(fehlendesPflichtfeld(form)).toBeNull()
  expect(speicherFelder({ ...form, pros: [' Ruhig ', ''] })).toMatchObject({
    pros: ['Ruhig'],
    webseite: null,
    aufwunschliste: true,
    top_favorit: false,
  })
})
