import { describe, expect, it } from 'vitest'
import { resolveLocale } from '@/i18n/config'
import { empfaengerNachSprache, empfaengerSprachen, nutzerSprache, teamSprache } from '@/lib/db/sprache'
import { BESTAND_MANDANT_ID as A } from '@/lib/mandanten/bestand'
import { buildFeedbackStatusPush, buildRastplatzNearbyPush, buildWartungDuePush } from '@/lib/push-notifications'
import { buildVacationsIcs, icalFeedTexte } from '@/lib/ical-vacations'
import { mitAntwortsprache, sprachname } from '@/lib/ai/antwortsprache'
import { formatEndstandMediaList } from '@/lib/verbrauch-endstand'
import type { Vacation } from '@/lib/db/types'
import { asD1, schemaDb } from './helpers/sqlite-d1'

/** #414: Sprache des Empfängers und Server-Texte aus den Übersetzungen */
describe('Sprache des Empfängers', () => {
  it('Reihenfolge Nutzer → Team → Cookie → Accept-Language → Standard', () => {
    expect(resolveLocale({ userLocale: 'xx', tenantLocale: 'de', cookieLocale: 'yy' })).toBe('de')
    expect(resolveLocale({ tenantLocale: 'de-AT' })).toBe('de')
    expect(resolveLocale({ userLocale: 'fr', tenantLocale: 'es' })).toBe('de')
  })

  function db() {
    const raw = schemaDb()
    raw.exec(`
      INSERT INTO users (id, email, password_hash, role, sprache, letzter_mandant_id)
        VALUES ('u1', 'u1@example.test', 'x', 'standard', 'de', '${A}'),
               ('u2', 'u2@example.test', 'x', 'standard', 'fr', NULL);
    `)
    return asD1(raw)
  }

  it('liest Nutzer- und Team-Sprache in einer Abfrage, auch für unbekannte Nutzer', async () => {
    const d1 = db()
    const sprachen = await empfaengerSprachen(d1, A, ['u1', 'u2', 'gibt-es-nicht'])
    expect([...sprachen.entries()]).toEqual([
      ['u1', 'de'],
      ['u2', 'de'],
      ['gibt-es-nicht', 'de'],
    ])
    expect(await empfaengerNachSprache(d1, A, ['u1', 'u2', 'u1'])).toEqual([{ locale: 'de', userIds: ['u1', 'u2'] }])
    expect(await empfaengerSprachen(d1, A, [])).toEqual(new Map())
    expect(await nutzerSprache(d1, 'u1')).toBe('de')
    expect(await teamSprache(d1, A)).toBe('de')
  })
})

describe('Server-Texte aus messages/de.json', () => {
  it('Push-Mitteilungen mit Mehrzahl und Zahlenformat', () => {
    const rast = buildRastplatzNearbyPush({ rastplatzId: 'r', name: 'Autohof', distanceKm: 4.26, locale: 'de' })
    expect(rast.title).toBe('Rastplatz-Empfehlung voraus')
    expect(rast.body).toBe('In ca. 4,3 km: Autohof')

    const wartung = buildWartungDuePush({
      today: '2026-12-20',
      items: [
        { id: '1', name: 'Gasprüfung', ampel_status: 'ueberfaellig', naechste_faelligkeit: null },
        { id: '2', name: 'Reifen', ampel_status: 'ueberfaellig', naechste_faelligkeit: null },
        { id: '3', name: 'Dach', ampel_status: 'bald_faellig', naechste_faelligkeit: null },
        { id: '4', name: 'Bremsen', ampel_status: 'bald_faellig', naechste_faelligkeit: null },
      ],
    })
    expect(wartung.title).toBe('2 Wartungen überfällig')
    expect(wartung.body).toBe('Gasprüfung, Reifen und 2 weitere')

    const feedback = buildFeedbackStatusPush({ submissionId: 's', issueNumber: 7, title: 'Karte', type: 'enhancement', status: 'in_test' })
    expect(feedback.title).toBe('Verbesserung im Test')
    expect(feedback.body).toBe('Dein Vorschlag „Karte“: In Test (#7).')
  })

  it('Medienliste als sprachgerechte Aufzählung', () => {
    expect(formatEndstandMediaList(['Strom', 'Gas', 'Wasser'])).toBe('Strom, Gas und Wasser')
    expect(formatEndstandMediaList([])).toBe('Verbrauch')
  })

  it('iCal-Feeds und Termintexte', () => {
    expect(icalFeedTexte('stays_dep', 'de')).toEqual({
      label: 'Campingplätze + Abfahrt',
      description: 'Einzelne Aufenthalte plus separates Abfahrts-Event',
      calendarName: 'Camping Packliste – Aufenthalte inkl. Abfahrt',
    })
    const v = { id: 'v1', titel: 'Dänemark', startdatum: '2026-07-01', enddatum: '2026-07-10', abfahrtdatum: '2026-06-30' } as Vacation
    const ics = buildVacationsIcs({ vacations: [v], staysByVacationId: new Map(), view: 'summary', includeDeparture: true })
    expect(ics).toContain('X-WR-CALNAME:Camping Packliste Urlaube')
    expect(ics).toContain('SUMMARY:Abfahrt: Dänemark')
    expect(ics).toContain('Start: 2026-07-01')
  })

  it('KI: Prompt bleibt deutsch, Antwortsprache wird angehängt', () => {
    expect(sprachname('de')).toBe('Deutsch')
    expect(mitAntwortsprache('Prompt', 'de')).toMatch(/^Prompt\n.*auf Deutsch/)
  })
})
