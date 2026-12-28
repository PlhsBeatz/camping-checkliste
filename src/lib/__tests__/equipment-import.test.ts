import { describe, expect, it } from 'vitest'
import {
  EMPTY_VALUE_MAPS,
  completeValueMaps,
  decodeCsvBytes,
  detectDelimiter,
  guessColumnTargets,
  guessTransport,
  mappedFields,
  parseDelimited,
  parseImportDate,
  resolveImport,
  toDraftRows,
  type ResolveContext,
} from '@/lib/equipment-import'

const stamm = {
  kategorien: [
    { id: 'k-kueche', titel: 'Küche', hauptkategorie_id: 'hk-ww', hauptkategorie_titel: 'Wohnwagen' },
    { id: 'k-kleid', titel: 'Kleidung', hauptkategorie_id: 'hk-pers', hauptkategorie_titel: 'Persönlich' },
  ],
  hauptkategorien: [
    { id: 'hk-ww', name: 'Wohnwagen' },
    { id: 'hk-pers', name: 'Persönlich' },
  ],
  transports: [
    { id: 't-ww', name: 'Hobby 495', fahrzeugtyp: 'wohnwagen' },
    { id: 't-auto', name: 'Passat', fahrzeugtyp: 'auto' },
  ],
  tags: [{ id: 'tag-sommer', name: 'Sommer' }],
  mitreisende: [
    { id: 'p-anna', name: 'Anna' },
    { id: 'p-ben', name: 'Ben' },
  ],
  existing: [{ id: 'e-topf', was: 'Topf', kategorie_id: 'k-kueche' }],
}

describe('equipment-import: Einlesen', () => {
  it('erkennt Tab (Zwischenablage) und Semikolon', () => {
    expect(detectDelimiter('a\tb\tc\n1\t2\t3')).toBe('\t')
    expect(detectDelimiter('a;b;c')).toBe(';')
    const t = parseDelimited('Was;Gewicht\n"Topf; groß";1,5\n\n')
    expect(t.headers).toEqual(['Was', 'Gewicht'])
    expect(t.rows).toEqual([['Topf; groß', '1,5']])
  })

  it('dekodiert CSV als UTF-8, sonst windows-1252', () => {
    const utf8 = new TextEncoder().encode('Küche').buffer
    expect(decodeCsvBytes(utf8)).toBe('Küche')
    const cp1252 = new Uint8Array([0x4b, 0xfc, 0x63, 0x68, 0x65]).buffer // „Küche“ in windows-1252
    expect(decodeCsvBytes(cp1252)).toBe('Küche')
  })

  it('ordnet Spalten per Überschrift und Personen per Name zu', () => {
    const t = guessColumnTargets(['Gegenstand', 'Kategorie', 'Wo', 'Anna', 'Egal'], stamm.mitreisende)
    expect(t).toEqual([
      { kind: 'field', field: 'was' },
      { kind: 'field', field: 'kategorie' },
      { kind: 'field', field: 'transport' },
      { kind: 'person', mitreisenderId: 'p-anna' },
      { kind: 'ignore' },
    ])
  })

  it('liest Datumsformate', () => {
    expect(parseImportDate('01.05.2024')).toBe('2024-05-01')
    expect(parseImportDate('5/2023')).toBe('2023-05-01')
    expect(parseImportDate('2022')).toBe('2022-01-01')
    expect(parseImportDate('irgendwann')).toBeNull()
  })

  it('ordnet eigene Transportbegriffe zu (WW → Wohnwagen)', () => {
    expect(guessTransport('WW', stamm.transports)).toEqual({ kind: 'existing', id: 't-ww' })
    expect(guessTransport('passat', stamm.transports)).toEqual({ kind: 'existing', id: 't-auto' })
    expect(guessTransport('Dachbox', stamm.transports)).toEqual({ kind: 'new', name: 'Dachbox' })
  })
})

describe('equipment-import: Prüfung und Request', () => {
  const table = parseDelimited(
    [
      'Gegenstand\tBereich\tKategorie\tWo\tGewicht\tAnna\tBen\tImmer dabei\tTags',
      'Topf\tWohnwagen\tKüche\tWW\t0,8\t\t\tja\tSommer',
      'Badeschuhe\tPersönlich\tSchuhe\tAuto\t0,3\tx\tx\t\tSommer, Strand',
      '\tWohnwagen\tKüche\t\t\t\t\t\t',
      'Grill\tDraußen\tGrillen\tWW\tschwer\t\t\t\t',
    ].join('\n')
  )
  const targets = guessColumnTargets(table.headers, stamm.mitreisende)
  const rows = toDraftRows(table, targets)
  const maps = completeValueMaps(rows, EMPTY_VALUE_MAPS, stamm)
  const ctx = (o: Partial<ResolveContext> = {}): ResolveContext => ({
    ...stamm,
    fields: mappedFields(targets),
    createMissingTags: true,
    duplicateMode: 'skip',
    ...o,
  })

  it('prüft Zeilen und legt fehlende Struktur an statt Fehler', () => {
    const { preview, payload } = resolveImport(rows, maps, ctx(), 'test.xlsx')
    expect(preview.map((p) => p.state)).toEqual(['skip', 'new', 'error', 'error'])
    expect(preview[2]!.messages).toContainEqual({ code: 'wasMissing' })
    expect(preview[3]!.messages[0]!.code).toBe('weightInvalid')
    // „Schuhe“ in vorhandener HK „Persönlich“, „Grillen“ in neuer HK „Draußen“
    expect(payload.newKategorien.map((k) => k.titel)).toEqual(['Schuhe', 'Grillen'])
    expect(payload.newHauptkategorien).toEqual([{ titel: 'Draußen' }])
    expect(payload.newTags).toEqual([{ titel: 'Strand' }])
    const schuhe = payload.create[0]!
    expect(schuhe.mitreisenden_typ).toBe('ausgewaehlte')
    expect(schuhe.standard_mitreisende).toEqual(['p-anna', 'p-ben'])
    expect(schuhe.transport).toEqual({ id: 't-auto' })
    expect(schuhe.tags).toEqual([{ id: 'tag-sommer' }, { ref: 0 }])
  })

  it('meldet eine Kategorie, die unter einer anderen Hauptkategorie schon existiert', () => {
    const pruefe = (hk: string, k: string) => {
      const r = toDraftRows(parseDelimited(`Gegenstand\tHauptkategorie\tKategorie\nPfanne\t${hk}\t${k}`), [
        { kind: 'field', field: 'was' },
        { kind: 'field', field: 'hauptkategorie' },
        { kind: 'field', field: 'kategorie' },
      ])
      return resolveImport(r, completeValueMaps(r, EMPTY_VALUE_MAPS, stamm), ctx(), 'x')
    }
    const falsch = pruefe('Persönlich', 'Küche')
    expect(falsch.preview[0]).toMatchObject({
      state: 'new',
      kategorieNeu: true,
      andereHauptkategorie: 'Wohnwagen',
      warnings: [{ code: 'kategorieAndereHaupt', value: 'Wohnwagen' }],
    })
    expect(falsch.payload.newKategorien).toEqual([{ titel: 'Küche', hauptkategorie: { id: 'hk-pers' } }])
    for (const [hk, k] of [['Wohnwagen', 'Küche'], ['', 'Küche'], ['Persönlich', 'Schuhe']] as const) {
      expect(pruefe(hk, k).preview[0]!.warnings).toEqual([])
    }
  })

  it('aktualisiert Dubletten nur mit gelieferten Feldern', () => {
    const { payload } = resolveImport(rows, maps, ctx({ duplicateMode: 'update' }), 'x')
    expect(payload.update).toHaveLength(1)
    expect(payload.update[0]).toMatchObject({ id: 'e-topf', is_standard: true, einzelgewicht: 0.8 })
    expect(payload.update[0]!.details).toBeUndefined()
  })

  it('zeilenweise Abweichung und unbekannte Tags ohne Anlegen', () => {
    const { preview, payload } = resolveImport(
      rows,
      maps,
      ctx({ rowModes: { 2: 'create' }, createMissingTags: false }),
      'x'
    )
    expect(preview[0]!.state).toBe('new')
    expect(payload.newTags).toEqual([])
    expect(preview[1]!.warnings).toContainEqual({ code: 'tagUnknown', value: 'Strand' })
  })
})
