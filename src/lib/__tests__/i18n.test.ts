import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { parseAcceptLanguage, resolveLocale } from '@/i18n/config'
import {
  compareText,
  dateFnsLocale,
  formatCurrency,
  formatDate,
  formatDateRange,
  formatDateTime,
  formatNumber,
} from '@/lib/i18n/format'
import { createZodErrorMap } from '@/lib/i18n/zod-errors'
import de from '../../../messages/de.json'

describe('Sprachauflösung', () => {
  it('Accept-Language nach Gewichtung', () => {
    expect(parseAcceptLanguage('en;q=0.5, de-AT, de;q=0.9, *;q=0.1')).toEqual(['de-at', 'de', 'en'])
    expect(parseAcceptLanguage(null)).toEqual([])
  })

  it('Nutzer → Cookie → Accept-Language → Standard', () => {
    expect(resolveLocale({ userLocale: 'de', cookieLocale: 'xx' })).toBe('de')
    expect(resolveLocale({ cookieLocale: 'de-CH' })).toBe('de')
    expect(resolveLocale({ acceptLanguage: 'fr, de-AT;q=0.8' })).toBe('de')
    // Nicht unterstützte Sprache → Standard
    expect(resolveLocale({ userLocale: 'fr', cookieLocale: 'en', acceptLanguage: 'es' })).toBe('de')
    expect(resolveLocale({})).toBe('de')
  })
})

describe('Format-Helfer (wie bisher de-DE)', () => {
  const d = new Date(2026, 11, 4, 14, 30, 5)

  it('Datum und Zeit wie toLocale…String', () => {
    expect(formatDate(d)).toBe(d.toLocaleDateString('de-DE'))
    expect(formatDate(d, { day: '2-digit', month: '2-digit', year: 'numeric' })).toBe('04.12.2026')
    expect(formatDateTime(d)).toBe(d.toLocaleString('de-DE'))
    expect(formatDateTime(d, { dateStyle: 'short', timeStyle: 'short' })).toBe(
      d.toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' })
    )
    expect(formatDateRange(new Date(2026, 11, 4), new Date(2026, 11, 10))).toContain('2026')
  })

  it('Zahl, Währung, Sortierung, date-fns', () => {
    expect(formatNumber(1234.5)).toBe('1.234,5')
    expect(formatNumber(2.345, { maximumFractionDigits: 2 })).toBe('2,35')
    expect(formatCurrency(1234.5, 'EUR', { minimumFractionDigits: 2 })).toBe((1234.5).toLocaleString('de-DE', { style: 'currency', currency: 'EUR' }))
    expect(['Zelt', 'Äpfel', 'apfel', 'Ofen'].sort(compareText)).toEqual(['apfel', 'Äpfel', 'Ofen', 'Zelt'])
    expect(dateFnsLocale().code).toBe('de')
  })
})

describe('zod-Fehler-Map', () => {
  const map = createZodErrorMap('de')
  const meldung = (schema: z.ZodType, input: unknown) =>
    schema.safeParse(input, { error: map }).error?.issues[0]?.message

  it('deutsche Standardtexte', () => {
    expect(meldung(z.object({ titel: z.string() }), {})).toBe('Pflichtfeld')
    expect(meldung(z.string(), 42)).toBe('Ungültiger Wert')
    expect(meldung(z.string().max(3), 'zu lang')).toBe('Höchstens 3 Zeichen')
    expect(meldung(z.string().min(1), '')).toBe('Pflichtfeld')
    expect(meldung(z.string().min(5), 'ab')).toBe('Mindestens 5 Zeichen')
    expect(meldung(z.number().max(10), 11)).toBe('Höchstens 10')
    expect(meldung(z.array(z.string()).max(1), ['a', 'b'])).toBe('Höchstens 1 Eintrag')
    expect(meldung(z.email(), 'x')).toBe('Ungültige E-Mail')
    expect(meldung(z.enum(['a', 'b']), 'c')).toBe('Ungültige Auswahl')
    expect(meldung(z.number().int(), 1.5)).toBe('Bitte eine ganze Zahl eingeben')
    expect(meldung(z.strictObject({}), { x: 1 })).toBe('Unbekannte Felder: x')
  })

  it('eigene Meldungen im Schema haben Vorrang', () => {
    const schema = z.string().min(1, 'Titel fehlt')
    expect(schema.safeParse('').error?.issues[0]?.message).toBe('Titel fehlt')
  })
})

describe('messages/de.json', () => {
  it('keine leeren Texte', () => {
    const leer: string[] = []
    const walk = (obj: unknown, pfad: string) => {
      if (typeof obj === 'string') {
        if (!obj.trim()) leer.push(pfad)
        return
      }
      for (const [k, v] of Object.entries(obj as Record<string, unknown>)) walk(v, pfad ? `${pfad}.${k}` : k)
    }
    walk(de, '')
    expect(leer).toEqual([])
  })
})
