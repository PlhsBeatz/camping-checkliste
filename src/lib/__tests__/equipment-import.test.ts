import { describe, expect, it } from 'vitest'
import {
  buildImportPreview,
  detectDelimiter,
  guessMapping,
  parseCsv,
} from '@/lib/equipment-csv'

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
