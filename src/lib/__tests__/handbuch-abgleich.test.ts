import { describe, expect, it } from 'vitest'
import { MOTIVE } from '../../../scripts/doku/motive.mjs'
import {
  BEREICHE,
  abgleichSeitRelease,
  begruendung,
  bereicheVon,
  bereichText,
  bewertePr,
  istOberflaeche,
} from '../../../scripts/hilfe/abgleich-regeln.mjs'
import { HILFE_KAPITEL } from '../hilfe/ziele'

const PACKLISTE = 'src/components/packing-list/zeile.tsx'
const HEUTE = 'src/components/heute/urlaub-kachel.tsx'
const motive = MOTIVE.map((m) => m.name)
const name = (datei: string) => bereichText(bereicheVon([datei]))

describe('Zuordnung', () => {
  it('nennt nur vorhandene Kapitel und deckt alle ab', () => {
    expect([...new Set(BEREICHE.flatMap((b) => b.kapitel))].sort()).toEqual([...HILFE_KAPITEL].sort())
  })

  it('ordnet jedes Motiv genau einem Bereich zu', () => {
    const treffer = motive.map((m) => [m, BEREICHE.filter((b) => b.motive.some((p) => m.startsWith(p))).length])
    expect(treffer.filter(([, n]) => n !== 1)).toEqual([])
  })

  it('hat keine Motiv-Anfänge ohne Motiv', () => {
    const tot = BEREICHE.flatMap((b) => b.motive).filter((p) => !motive.some((m) => m.startsWith(p)))
    expect(tot).toEqual([])
  })

  it.each([
    ['src/app/page.tsx', 'Heute'],
    ['src/app/packliste/druck/page.tsx', 'Packliste'],
    ['src/app/pack-status/page.tsx', 'Pack-Status'],
    ['src/components/booking-import-dialog.tsx', 'Buchungsmails'],
    ['src/components/booking-status-badge.tsx', 'Urlaube und Reiseplan'],
    ['src/app/einstellungen/module/page.tsx', 'Einrichtung und Einstellungen'],
    ['src/app/einstellungen/wartung-vorlagen/page.tsx', 'Wartung'],
    ['src/app/einstellungen/tags/page.tsx', 'Ausrüstung'],
    ['src/app/einstellungen/standort/page.tsx', 'Rastplätze'],
    ['src/components/page-shell.tsx', 'Bereich unklar'],
  ])('%s → %s', (datei, bereich) => expect(name(datei)).toBe(bereich))

  it.each([
    'src/app/api/packing-items/route.ts',
    'src/lib/db/packing.ts',
    'src/app/betrieb/page.tsx',
    'src/components/ui/button.tsx',
    'src/components/urlaube/urlaubsliste-skeleton.tsx',
    'e2e/packliste.spec.ts',
  ])('%s zählt nicht als Oberfläche', (datei) => expect(istOberflaeche(datei)).toBe(false))
})

describe('begruendung', () => {
  it.each([
    ['Text\n\nHandbuch: nicht nötig – nur Abstände geändert\r\nmehr', 'nur Abstände geändert'],
    ['**Handbuch:** nicht nötig - Fehlerbehebung', 'Fehlerbehebung'],
    ['- Handbuch: Nicht nötig: intern', 'intern'],
  ])('liest %j', (text, grund) => expect(begruendung(text)).toBe(grund))

  it.each([
    null,
    '',
    'Handbuch: nicht nötig',
    'Handbuch: nicht nötig – ',
    'Handbuch: nicht nötig –\nNächste Zeile',
    '<!-- Handbuch: nicht nötig – Grund -->',
    'Handbuch und DESIGN.md ergänzt',
  ])('verlangt einen Grund: %j', (text) => expect(begruendung(text)).toBeNull())
})

describe('bewertePr', () => {
  it('unterscheidet die Fälle', () => {
    expect(bewertePr({ dateien: ['src/lib/db/packing.ts'] }).status).toBe('keine-oberflaeche')
    expect(bewertePr({ dateien: [PACKLISTE] }).status).toBe('fehlt')
    expect(bewertePr({ dateien: ['messages/de.json'] }).status).toBe('fehlt')
    expect(bewertePr({ dateien: [PACKLISTE, 'docs/handbuch/packen.md'] }).status).toBe('handbuch-geaendert')
    expect(bewertePr({ dateien: [PACKLISTE], beschreibung: 'Handbuch: nicht nötig – nur Farbe' }).status).toBe(
      'begruendet'
    )
  })

  it('lässt ein neues Bild allein nicht als Handbuch-Änderung gelten', () => {
    expect(bewertePr({ dateien: [PACKLISTE, 'docs/bilder/packliste-pc.webp'] }).status).toBe('fehlt')
  })
})

describe('abgleichSeitRelease', () => {
  const pr = (titel: string, ...dateien: string[]) => ({ titel, dateien })
  const titel = (liste: { titel: string }[]) => liste.map((a) => a.titel)

  it('meldet offene Änderungen und trennt nachgezogene ab', () => {
    const e = abgleichSeitRelease(
      [pr('A', PACKLISTE), pr('B', HEUTE), pr('C', 'src/lib/x.ts'), pr('D', 'docs/handbuch/packen.md')],
      motive
    )
    expect(titel(e.offen)).toEqual(['B'])
    expect(titel(e.spaeter)).toEqual(['A'])
  })

  it('zählt ein früher geändertes Kapitel nicht als nachgezogen', () => {
    const e = abgleichSeitRelease([pr('Doku', 'docs/handbuch/packen.md'), pr('A', PACKLISTE)], motive)
    expect(titel(e.offen)).toEqual(['A'])
  })

  it('lässt Unklares offen, auch wenn später ein Kapitel geändert wurde', () => {
    const e = abgleichSeitRelease([pr('A', 'messages/de.json'), pr('Doku', 'docs/handbuch/packen.md')], motive)
    expect(titel(e.offen)).toEqual(['A'])
  })

  it('nennt nur Bilder, die seit der letzten Änderung nicht neu aufgenommen wurden', () => {
    const e = abgleichSeitRelease(
      [
        pr('Bild zu früh', 'docs/bilder/packliste-handy.webp'),
        pr('A', PACKLISTE, 'docs/bilder/drucken-pc.webp'),
        pr('Bild danach', 'docs/bilder/packliste-pc.webp'),
      ],
      ['packliste-pc', 'packliste-handy', 'drucken-pc', 'heute-pc']
    )
    expect(e.bilder).toEqual(['packliste-handy'])
  })
})
