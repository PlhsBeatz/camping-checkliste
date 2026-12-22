import type { DatabaseSync } from 'node:sqlite'
import type { D1Database } from '@cloudflare/workers-types'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { chatJson } = vi.hoisted(() => ({ chatJson: vi.fn() }))
vi.mock('@/lib/ai/openrouter-client', () => ({ chatJson }))
vi.mock('@/lib/logger', () => ({ logger: { warn: vi.fn() } }))

import { applyGepacktFuerVorschlag, createDefaultEquipmentFormValues } from '@/lib/equipment-form'
import { gepacktFuerAusKi, regelGepacktFuer } from '@/lib/gepackt-fuer-suggest'
import { BESTAND_MANDANT_ID as A } from '@/lib/mandanten/bestand'
import { suggestCategoryForName } from '@/lib/packing-category-suggest'
import { asD1, schemaDb } from './helpers/sqlite-d1'

/** Vorschlag „Gepackt für“ beim Anlegen von Ausrüstung (#473) */
const B = 'team-b'
const PERSONEN = [
  { id: 'anna', name: 'Anna Muster', personentyp: 'erwachsen' },
  { id: 'ben', name: 'Ben Muster', personentyp: 'erwachsen' },
  { id: 'mia', name: 'Mia Muster', personentyp: 'kind' },
]
const individuell = (was: string, ...ids: string[]) => ({
  was,
  mitreisenden_typ: 'ausgewaehlte' as const,
  standard_mitreisende: ids,
})

describe('regelGepacktFuer', () => {
  it('erkennt Mitreisende im Namen, auch im Genitiv', () => {
    expect(regelGepacktFuer('Annas Regenjacke', [], PERSONEN)).toEqual({
      mitreisenden_typ: 'ausgewaehlte',
      standard_mitreisende: ['anna'],
    })
    expect(regelGepacktFuer('Annanas', [], PERSONEN)).toBeNull()
  })

  it('übernimmt eine einheitliche Zuordnung gleicher Ausrüstung, nicht eine widersprüchliche', () => {
    expect(
      regelGepacktFuer('Grill', [{ was: 'grill', mitreisenden_typ: 'pauschal', standard_mitreisende: [] }], PERSONEN)
    ).toEqual({ mitreisenden_typ: 'pauschal', standard_mitreisende: [] })
    expect(
      regelGepacktFuer('Schlafsack', [individuell('Schlafsack', 'anna'), individuell('Schlafsack', 'ben')], PERSONEN)
    ).toBeNull()
  })
})

describe('gepacktFuerAusKi', () => {
  it('bildet Kürzel auf Personen ab und verwirft Unbekanntes', () => {
    expect(gepacktFuerAusKi({ gepackt_fuer: 'personen', personen: ['P3'] }, PERSONEN)).toEqual({
      mitreisenden_typ: 'ausgewaehlte',
      standard_mitreisende: ['mia'],
    })
    expect(gepacktFuerAusKi({ gepackt_fuer: 'personen', personen: ['P1', 'P2', 'P3'] }, PERSONEN)?.mitreisenden_typ).toBe('alle')
    expect(gepacktFuerAusKi({ gepackt_fuer: 'personen', personen: ['P9'] }, PERSONEN)).toBeNull()
    expect(gepacktFuerAusKi({ gepackt_fuer: 'personen', personen: [] }, PERSONEN)).toBeNull()
    expect(gepacktFuerAusKi({ gepackt_fuer: 'jemand' }, PERSONEN)).toBeNull()
  })
})

describe('applyGepacktFuerVorschlag', () => {
  it('setzt ohne Vorschlag „Alle“ und lässt gesperrte Status unverändert', () => {
    const form = { ...createDefaultEquipmentFormValues('x'), mitreisenden_typ: 'pauschal' as const }
    expect(applyGepacktFuerVorschlag(form, null).mitreisenden_typ).toBe('alle')
    const fest = { ...form, status: 'Fest Installiert' }
    expect(applyGepacktFuerVorschlag(fest, null)).toBe(fest)
  })
})

describe('suggestCategoryForName mit „Gepackt für“', () => {
  let raw: DatabaseSync
  let db: D1Database
  const ki = { apiKey: 'k', allowAi: true, gepacktFuer: true }

  beforeEach(() => {
    chatJson.mockReset()
    raw = schemaDb()
    raw.exec(`
      INSERT INTO mandanten (id, name) VALUES ('${B}', 'Team B');
      INSERT INTO hauptkategorien (id, titel, reihenfolge, mandant_id) VALUES ('h', 'H', 0, '${A}'), ('hB', 'H', 0, '${B}');
      INSERT INTO kategorien (id, titel, hauptkategorie_id, reihenfolge, mandant_id)
        VALUES ('kleidung', 'Kleidung', 'h', 0, '${A}'), ('kB', 'Kleidung', 'hB', 0, '${B}');
      INSERT INTO mitreisende (id, name, personentyp, mandant_id) VALUES
        ('anna', 'Anna', 'erwachsen', '${A}'), ('mia', 'Mia', 'kind', '${A}'), ('fremd', 'Zoe', 'kind', '${B}');
      INSERT INTO ausruestungsgegenstaende (id, was, kategorie_id, mitreisenden_typ, mandant_id) VALUES
        ('e1', 'Annas Bikini', 'kleidung', 'ausgewaehlte', '${A}'),
        ('e2', 'Geheimes Kleid', 'kB', 'ausgewaehlte', '${B}');
      INSERT INTO ausruestungsgegenstaende_standard_mitreisende (gegenstand_id, mitreisender_id, mandant_id)
        VALUES ('e1', 'anna', '${A}'), ('e2', 'fremd', '${B}');
    `)
    db = asD1(raw)
  })

  it('fragt die KI ohne Namen und ohne fremde Teams, speichert die Antwort zwischen', async () => {
    chatJson.mockResolvedValue({
      json: { kategorie_id: 'kleidung', begruendung: 'passt', gepackt_fuer: 'personen', personen: ['P2'] },
    })
    const erwartet = {
      kategorie_id: 'kleidung',
      gepackt_fuer: { mitreisenden_typ: 'ausgewaehlte', standard_mitreisende: ['mia'] },
    }
    expect(await suggestCategoryForName(db, A, 'Schwimmflügel', ki)).toMatchObject(erwartet)
    const prompt = JSON.stringify(chatJson.mock.calls[0])
    expect(prompt).toContain('P1 | Erwachsener | bisher zugeordnet: bikini')
    expect(prompt).toContain('P2 | Kind')
    expect(prompt).not.toMatch(/anna|mia\b|zoe|geheim/i)

    expect(await suggestCategoryForName(db, A, 'Schwimmflügel', ki)).toMatchObject(erwartet)
    expect(chatJson).toHaveBeenCalledTimes(1)
  })

  it('behält Vorschläge aus eigenen Daten, wenn die KI ausfällt', async () => {
    chatJson.mockRejectedValue(new Error('Kontingent'))
    expect(await suggestCategoryForName(db, A, 'Mias Mütze', ki)).toMatchObject({
      kategorie_id: null,
      gepackt_fuer: { mitreisenden_typ: 'ausgewaehlte', standard_mitreisende: ['mia'] },
    })
    await expect(suggestCategoryForName(db, A, 'Unbekanntes', ki)).rejects.toThrow('Kontingent')
  })

  it('ohne Anfrage bleibt die Antwort wie bisher', async () => {
    chatJson.mockResolvedValue({ json: { kategorie_id: 'kleidung', begruendung: 'passt', gepackt_fuer: 'alle' } })
    expect(await suggestCategoryForName(db, A, 'Schwimmflügel', { ...ki, gepacktFuer: false })).toEqual({
      kategorie_id: 'kleidung', begruendung: 'passt', quelle: 'ki', duplicate: null,
    })
  })
})
