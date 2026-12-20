import { describe, expect, it } from 'vitest'
import { istLandCode, landCode, normalisiereLand } from '@/lib/laender'
import { formatLand } from '@/lib/i18n/format'
import { normalizePlaceLabels, preparePlaceFieldChange, sanitizeStoredPlaceFields } from '@/lib/place-value-normalize'

/** #415: Länder als ISO-Codes speichern, übersetzt anzeigen */
describe('Länder als ISO-Codes', () => {
  it('erkennt Namen in mehreren Sprachen und Codes', () => {
    expect(landCode('Deutschland')).toBe('DE')
    expect(landCode('Germany')).toBe('DE')
    expect(landCode(' österreich ')).toBe('AT')
    expect(landCode('nl')).toBe('NL')
    expect(landCode('UK')).toBe('GB')
    expect(landCode('Atlantis')).toBeNull()
    expect(landCode('')).toBeNull()
    expect(istLandCode('DE')).toBe(true)
    expect(istLandCode('Deutschland')).toBe(false)
  })

  it('speichert Codes, unbekannte Werte bleiben erhalten', () => {
    expect(normalisiereLand('Italien')).toBe('IT')
    expect(normalisiereLand('  Atlantis ')).toBe('Atlantis')
    expect(normalisiereLand('  ')).toBeNull()
    expect(normalisiereLand(null)).toBeNull()
  })

  it('zeigt Codes als Namen in der Sprache der Seite, sonst den Rohwert', () => {
    expect(formatLand('DE', 'de')).toBe('Deutschland')
    expect(formatLand('NL', 'de')).toBe('Niederlande')
    expect(formatLand('Atlantis', 'de')).toBe('Atlantis')
    expect(formatLand(null, 'de')).toBe('')
  })

  it('Google-/Formularwerte werden beim Speichern zu Codes', () => {
    expect(normalizePlaceLabels({ land: 'Germany', bundesland: 'Bavaria' })).toMatchObject({ land: 'DE', bundesland: 'Bayern' })
    expect(sanitizeStoredPlaceFields({ land: 'Frankreich' }).land).toBe('FR')
  })

  it('Änderungsvorschlag nur bei anderem Land, dann als Code', () => {
    expect(preparePlaceFieldChange('land', 'DE', 'Germany')).toBeNull()
    expect(preparePlaceFieldChange('land', 'Deutschland', 'DE')).toBeNull()
    expect(preparePlaceFieldChange('land', 'DE', 'Austria')).toMatchObject({ field: 'land', proposed: 'AT' })
  })
})
