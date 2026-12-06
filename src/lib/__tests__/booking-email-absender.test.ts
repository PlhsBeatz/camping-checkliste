import { describe, expect, it, vi } from 'vitest'
import type { D1Database } from '@cloudflare/workers-types'
import {
  absenderDomain,
  absenderErlaubt,
  normalizeAbsenderAdresse,
  normalizeAbsenderEintrag,
  parseAbsenderListe,
} from '@/lib/booking-email-absender'
import { ingestBookingEmail } from '@/lib/booking-email-ingest'
import { getMailTransport, resolveMailTransportName } from '@/lib/mail/mail-transport'

describe('Absenderprüfung Buchungsmail (#353)', () => {
  it('normalisiert Adressen aus Kopfzeilen und Umschlag', () => {
    expect(normalizeAbsenderAdresse('Camping Sonnenhof <Buchung@Sonnenhof.DE>')).toBe('buchung@sonnenhof.de')
    expect(normalizeAbsenderAdresse('ich+caf_=import=example.org@gmail.com')).toBe('ich@gmail.com')
    expect(normalizeAbsenderAdresse('"Müller, Hans" <hans@example.org>')).toBe('hans@example.org')
    expect(normalizeAbsenderAdresse('kein-absender')).toBeNull()
    expect(normalizeAbsenderAdresse(null)).toBeNull()
  })

  it('Einträge: Adresse oder @domain', () => {
    expect(normalizeAbsenderEintrag(' @Platz.de ')).toBe('@platz.de')
    expect(normalizeAbsenderEintrag('info@platz.de')).toBe('info@platz.de')
    expect(normalizeAbsenderEintrag('@localhost')).toBeNull()
    expect(normalizeAbsenderEintrag('platz.de')).toBeNull()
  })

  it('Freitext-Liste: Zeilen, Komma, Dubletten, ungültige Angaben', () => {
    expect(parseAbsenderListe('a@b.de\n@c.de, a@b.de;\n\nquatsch')).toEqual({
      eintraege: ['a@b.de', '@c.de'],
      ungueltig: ['quatsch'],
    })
  })

  it('prüft Umschlag und From-Kopf, Domain inkl. Subdomains', () => {
    const liste = ['@sonnenhof.de', 'ich@gmail.com']
    expect(absenderErlaubt(liste, ['x@mail.sonnenhof.de', null])).toBe(true)
    expect(absenderErlaubt(liste, ['ich+caf_=a=b@gmail.com', 'Fremd <x@fremd.de>'])).toBe(true)
    expect(absenderErlaubt(liste, ['spam@fremd.de', 'Spam <spam@fremd.de>'])).toBe(false)
    expect(absenderErlaubt(liste, ['x@nicht-sonnenhof.de', null])).toBe(false)
  })

  it('leere Liste erlaubt alles (Verhalten wie bisher)', () => {
    expect(absenderErlaubt([], ['wer@auch-immer.de'])).toBe(true)
  })

  it('Logs zeigen nur die Domain', () => {
    expect(absenderDomain('Hans <hans@example.org>')).toBe('example.org')
  })

  it('Ingest verwirft unbekannte Absender, ohne die Mail zu lesen oder zu speichern', async () => {
    const statements: string[] = []
    const db = {
      prepare: vi.fn((sql: string) => {
        statements.push(sql)
        return {
          bind: () => ({
            first: async () => ({ wert: JSON.stringify(['@sonnenhof.de']) }),
            run: async () => ({}),
          }),
        }
      }),
    } as unknown as D1Database
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const raw = { getReader: vi.fn() }
    const message = {
      from: 'spam@fremd.de',
      headers: new Headers({ from: 'Spam <spam@fremd.de>' }),
      raw,
    } as unknown as ForwardableEmailMessage

    await expect(ingestBookingEmail(message, { DB: db })).resolves.toBe('abgelehnt')
    expect(statements).toHaveLength(1)
    expect(statements[0]).toContain('FROM app_einstellungen')
    expect(raw.getReader).not.toHaveBeenCalled()
    expect(warn.mock.calls.join(' ')).toContain('fremd.de')
    expect(warn.mock.calls.join(' ')).not.toContain('spam@')
    warn.mockRestore()
  })
})

describe('MailTransport (#353)', () => {
  it('Standard und unbekannte Werte: none', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    expect(resolveMailTransportName(undefined)).toBe('none')
    expect(resolveMailTransportName(' NONE ')).toBe('none')
    expect(resolveMailTransportName('smtpp')).toBe('none')
    warn.mockRestore()
  })

  it('none verschickt nichts', async () => {
    const t = getMailTransport({})
    expect(t.aktiv).toBe(false)
    await expect(t.send({ to: 'a@b.de', subject: 'x', text: 'y' })).resolves.toEqual({
      sent: false,
      reason: 'disabled',
    })
  })
})
