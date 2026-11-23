import { describe, expect, it } from 'vitest'
import {
  buildImportPreview,
  detectDelimiter,
  guessMapping,
  parseCsv,
} from '@/lib/equipment-csv'
import { toReadonlyPackliste } from '@/lib/packliste-readonly'
import { isPlausibleShareToken } from '@/lib/db/share-links'
import type { PackingItem } from '@/lib/db/types'

describe('equipment-csv', () => {
  it('erkennt Semikolon, Komma und Tab', () => {
    expect(detectDelimiter('a;b;c\n1;2;3')).toBe(';')
    expect(detectDelimiter('a,b,c')).toBe(',')
    expect(detectDelimiter('a\tb')).toBe('\t')
  })

  it('parst Anführungszeichen, Escapes, Zeilenumbrüche und BOM', () => {
    const csv = parseCsv('﻿Was;Details\r\n"Zelt; groß";"sagt ""hallo""\nzweite Zeile"\n\nStuhl;\n')
    expect(csv.headers).toEqual(['Was', 'Details'])
    expect(csv.rows).toEqual([
      ['Zelt; groß', 'sagt "hallo"\nzweite Zeile'],
      ['Stuhl', ''],
    ])
  })

  it('ordnet Spalten anhand der Überschriften zu', () => {
    expect(guessMapping(['Gegenstand', 'Kategorie', 'Gewicht (kg)', 'Menge', 'Foo'])).toEqual({
      was: 0,
      kategorie: 1,
      einzelgewicht: 2,
      standard_anzahl: 3,
      details: null,
      status: null,
    })
  })

  it('prüft Zeilen, Kategorien, Zahlen und Dubletten', () => {
    const csv = parseCsv(
      [
        'Was;Kategorie;Gewicht;Anzahl;Status',
        'Zelt;Schlafen;3,5 kg;1;normal',
        'Stuhl;;1.200;2;',
        'Tisch;Unbekannt;;;',
        ';Schlafen;;;',
        'Lampe;Schlafen;abc;;',
        'Zelt;schlafen;;;',
        'Kocher;Küche;;;',
      ].join('\n')
    )
    const preview = buildImportPreview(
      csv,
      guessMapping(csv.headers),
      [
        { id: 'k1', titel: 'Schlafen' },
        { id: 'k2', titel: 'Küche' },
      ],
      [{ was: 'kocher', kategorie_id: 'k2' }],
      'k2'
    )
    expect(preview.map((p) => p.state)).toEqual([
      'ok',
      'ok',
      'error',
      'error',
      'error',
      'duplicate',
      'duplicate',
    ])
    expect(preview[0]!.row).toEqual({
      was: 'Zelt',
      kategorie_id: 'k1',
      einzelgewicht: 3.5,
      standard_anzahl: 1,
      status: 'Normal',
    })
    expect(preview[1]!.row).toMatchObject({ kategorie_id: 'k2', einzelgewicht: 1.2 })
    expect(preview[2]!.messages[0]).toContain('Unbekannt')
    expect(preview[0]!.line).toBe(2)
  })
})

describe('packliste-readonly', () => {
  const item = (p: Partial<PackingItem>): PackingItem => ({
    id: 'x',
    packliste_id: 'p',
    gegenstand_id: 'g',
    anzahl: 1,
    gepackt: false,
    mitreisenden_typ: 'pauschal',
    was: 'Ding',
    kategorie: 'K',
    hauptkategorie: 'H',
    created_at: '',
    ...p,
  })

  it('gruppiert nach Haupt-/Kategorie und zählt Gepacktes', () => {
    const res = toReadonlyPackliste({ titel: 'Sommer', startdatum: '2026-07-01', enddatum: '2026-07-14' }, [
      item({ was: 'B', hauptkategorie: 'Küche', kategorie: 'Kochen', orderHk: 2, orderK: 1 }),
      item({ was: 'A', hauptkategorie: 'Schlafen', kategorie: 'Zelt', orderHk: 1, orderK: 1, gepackt: true }),
      item({
        was: 'Schlafsack',
        hauptkategorie: 'Schlafen',
        kategorie: 'Zelt',
        orderHk: 1,
        orderK: 1,
        mitreisenden_typ: 'alle',
        bemerkung: '  ',
        mitreisende: [
          { mitreisender_id: 'm1', mitreisender_name: 'Anna', gepackt: true },
          { mitreisender_id: 'm2', mitreisender_name: 'Ben', gepackt: false },
        ],
      }),
    ])
    expect(res.groups.map((g) => g.hauptkategorie)).toEqual(['Schlafen', 'Küche'])
    expect(res.total).toBe(3)
    expect(res.gepackt).toBe(1)
    const schlafsack = res.groups[0]!.kategorien[0]!.items[1]!
    expect(schlafsack.gepackt).toBe(false)
    expect(schlafsack.bemerkung).toBeNull()
    expect(schlafsack.personen).toEqual([
      { name: 'Anna', gepackt: true },
      { name: 'Ben', gepackt: false },
    ])
  })
})

describe('share-links', () => {
  it('prüft das Token-Format vor der DB-Abfrage', () => {
    expect(isPlausibleShareToken('pl_' + 'a'.repeat(32))).toBe(true)
    expect(isPlausibleShareToken('pl_kurz')).toBe(false)
    expect(isPlausibleShareToken('xx_' + 'a'.repeat(32))).toBe(false)
  })
})
