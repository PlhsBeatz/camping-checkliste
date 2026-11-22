import { describe, expect, it } from 'vitest'
import {
  mergeParsedFields,
  parseBookingEmail,
  prepareBookingText,
  stripHtml,
} from '@/lib/booking-email-parser'

const BUCHUNG = `Hallo Familie Muster,

vielen Dank für Ihre Buchung. Ihre Buchung ist bestätigt.

Buchungsnummer: AB-12345
Campingplatz: Seeblick Camping
Anreise: 12.07.2026 Abreise: 19.07.2026
Stellplatz: 42
Torcode: 4711
Gesamtpreis: 1.234,50 €
`

describe('parseBookingEmail', () => {
  it('erkennt die Kernfelder einer typischen Buchungsbestätigung', () => {
    const parsed = parseBookingEmail(BUCHUNG, 'Buchungsbestätigung Seeblick Camping')
    expect(parsed.buchungsnummer).toBe('AB-12345')
    expect(parsed.start_datum).toBe('2026-07-12')
    expect(parsed.end_datum).toBe('2026-07-19')
    expect(parsed.zugangscode).toBe('4711')
    expect(parsed.preis_gesamt).toBe(1234.5)
    expect(parsed.buchungsstatus).toBe('gebucht')
    expect(parsed.campingplatz_name).toContain('Seeblick')
  })

  it('liest die Buchungsnummer notfalls aus dem Betreff', () => {
    const parsed = parseBookingEmail('Vielen Dank!', 'Fwd: Reservierungsbestätigung - 12613500')
    expect(parsed.buchungsnummer).toBe('12613500')
    expect(parsed.email_typ).toBe('reservierungsbestaetigung')
  })

  it('akzeptiert zweistellige Jahre und Datumsbereiche mit „bis“', () => {
    const parsed = parseBookingEmail('Aufenthalt vom 1.8.26 bis 5.8.26', '')
    expect(parsed.start_datum).toBe('2026-08-01')
    expect(parsed.end_datum).toBe('2026-08-05')
  })

  it('verwirft unplausible Zugangscodes', () => {
    const parsed = parseBookingEmail('Zugangscode: bitte an der Rezeption erfragen', '')
    expect(parsed.zugangscode).toBeNull()
  })

  it('erkennt Stornierungen', () => {
    const parsed = parseBookingEmail('Ihre Buchung wurde storniert.', 'Stornierung Ihrer Buchung')
    expect(parsed.email_typ).toBe('stornierung')
    expect(parsed.buchungsstatus).toBe('storniert')
  })
})

describe('prepareBookingText', () => {
  it('schneidet Weiterleitungs-Kopf und Zitatzeichen ab und hängt den Betreff an', () => {
    const body = [
      'Siehe unten',
      '---------- Forwarded message ---------',
      'From: Camping <info@example.org>',
      'Subject: Buchung',
      '> Anreise: 01.07.2026',
    ].join('\r\n')
    const text = prepareBookingText(body, 'Fwd: Buchung')
    expect(text).not.toContain('Siehe unten')
    expect(text).toContain('Anreise: 01.07.2026')
    expect(text).not.toMatch(/^>/m)
    expect(text.endsWith('Betreff: Buchung')).toBe(true)
  })
})

describe('stripHtml', () => {
  it('wandelt Umbrüche um und dekodiert einfache Entities', () => {
    expect(stripHtml('<p>A&amp;B</p><br/>C&nbsp;D')).toBe('A&B\nC D')
  })
})

describe('mergeParsedFields', () => {
  it('neue, gesetzte Werte gewinnen; leere überschreiben nichts', () => {
    const merged = mergeParsedFields(
      { buchungsnummer: 'ALT', platznummer: '7' },
      { buchungsnummer: 'NEU', platznummer: '', zugangscode: null }
    )
    expect(merged).toEqual({ buchungsnummer: 'NEU', platznummer: '7' })
  })
})
