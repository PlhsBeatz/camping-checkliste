import { describe, expect, it } from 'vitest'
import {
  addCalendarMonths,
  addMonthsToMonthEnd,
  computeAlterJahre,
  computeAmpelStatus,
  computeNaechsteFaelligkeit,
  computePersistedFaelligkeitFields,
  endOfCalendarMonth,
  normalizeFaelligkeitTyp,
  resolveEffectiveDueDate,
  type FaelligkeitCore,
} from '@/lib/faelligkeit-status'

const TODAY = '2026-06-15'

describe('Kalender-Hilfen', () => {
  it('addCalendarMonths kappt auf das Monatsende', () => {
    expect(addCalendarMonths('2026-01-31', 1)).toBe('2026-02-28')
    expect(addCalendarMonths('2028-01-31', 1)).toBe('2028-02-29')
    expect(addCalendarMonths('2026-11-15', 3)).toBe('2027-02-15')
    expect(addCalendarMonths('2026-03-15', -3)).toBe('2025-12-15')
  })

  it('endOfCalendarMonth / addMonthsToMonthEnd', () => {
    expect(endOfCalendarMonth('2026-02-03')).toBe('2026-02-28')
    expect(addMonthsToMonthEnd('2026-01-10', 13)).toBe('2027-02-28')
  })

  it('normalisiert den Legacy-Typ', () => {
    expect(normalizeFaelligkeitTyp('historie_mit_intervall')).toBe('intervall')
    expect(normalizeFaelligkeitTyp('festes_datum')).toBe('festes_datum')
  })
})

describe('computeNaechsteFaelligkeit', () => {
  it('taggenau', () => {
    expect(computeNaechsteFaelligkeit('2026-03-10', 'tage', 30)).toBe('2026-04-09')
    expect(computeNaechsteFaelligkeit('2026-03-10', 'jahre', 2)).toBe('2028-03-10')
  })

  it('monatsende (nur für Monate/Jahre)', () => {
    expect(computeNaechsteFaelligkeit('2026-03-10', 'monate', 6, 'monatsende')).toBe('2026-09-30')
    expect(computeNaechsteFaelligkeit('2026-03-10', 'tage', 10, 'monatsende')).toBe('2026-03-20')
  })
})

describe('computeAmpelStatus', () => {
  const base: FaelligkeitCore = { typ: 'festes_datum', warnung_tage_vorher: 30 }

  it('überfällig, bald fällig, ok', () => {
    expect(computeAmpelStatus({ ...base, gueltig_bis: '2026-06-14' }, TODAY)).toBe('ueberfaellig')
    expect(computeAmpelStatus({ ...base, gueltig_bis: '2026-06-15' }, TODAY)).toBe('bald_faellig')
    expect(computeAmpelStatus({ ...base, gueltig_bis: '2026-07-15' }, TODAY)).toBe('bald_faellig')
    expect(computeAmpelStatus({ ...base, gueltig_bis: '2026-07-16' }, TODAY)).toBe('ok')
  })

  it('ohne Datum ok, „nur Alter“ ohne Ablauf ist Info', () => {
    expect(computeAmpelStatus(base, TODAY)).toBe('ok')
    expect(
      computeAmpelStatus({ typ: 'alter_anzeige', bezug_datum: '2020-01-01', warnung_tage_vorher: 0 }, TODAY)
    ).toBe('nur_info')
  })

  it('Intervall rechnet aus der letzten Erledigung', () => {
    const f: FaelligkeitCore = {
      typ: 'intervall',
      letzte_erledigung_am: '2025-06-01',
      intervall_einheit: 'jahre',
      intervall_wert: 1,
      warnung_tage_vorher: 7,
    }
    expect(resolveEffectiveDueDate(f)).toBe('2026-06-01')
    expect(computeAmpelStatus(f, TODAY)).toBe('ueberfaellig')
  })
})

describe('computePersistedFaelligkeitFields', () => {
  it('Alter mit Intervall setzt „gültig bis“ aus dem Bezugsdatum', () => {
    expect(
      computePersistedFaelligkeitFields({
        typ: 'alter_anzeige',
        bezug_datum: '2020-05-01',
        intervall_einheit: 'jahre',
        intervall_wert: 10,
      })
    ).toEqual({ gueltig_bis: '2030-05-01', naechste_faelligkeit: '2030-05-01' })
  })

  it('Intervall setzt die nächste Fälligkeit', () => {
    expect(
      computePersistedFaelligkeitFields({
        typ: 'intervall',
        letzte_erledigung_am: '2026-01-15',
        intervall_einheit: 'monate',
        intervall_wert: 12,
        intervall_rhythmus: 'monatsende',
      })
    ).toEqual({ gueltig_bis: null, naechste_faelligkeit: '2027-01-31' })
  })

  it('festes Datum übernimmt „gültig bis“', () => {
    expect(
      computePersistedFaelligkeitFields({ typ: 'festes_datum', gueltig_bis: '2027-03-01 00:00:00' })
    ).toEqual({ gueltig_bis: '2027-03-01', naechste_faelligkeit: '2027-03-01' })
  })
})

describe('computeAlterJahre', () => {
  it('rundet ab und wird nicht negativ', () => {
    expect(computeAlterJahre('2016-06-16', TODAY)).toBe(9)
    expect(computeAlterJahre('2030-01-01', TODAY)).toBe(0)
  })
})
