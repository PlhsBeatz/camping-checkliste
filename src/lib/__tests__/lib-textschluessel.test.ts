import { describe, expect, it } from 'vitest'
import de from '../../../messages/de.json'
import { mergeStayBookingFields } from '@/lib/booking-merge'
import { BUCHUNGSSTATUS_OPTIONS, EMAIL_TYP_OPTIONS } from '@/lib/booking-types'
import { vapidSetupProblem } from '@/lib/push-vapid-errors'
import { RASTPLATZ_MERKMALE, isRastplatzMerkmal } from '@/lib/rastplatz-merkmale'
import { FAHRZEUGTYPEN } from '@/lib/transport-types'

/** Lib-Code liefert Schlüssel, die Texte stehen in der Sprachdatei (#587) */
describe('Textschlüssel aus src/lib', () => {
  it.each([
    ['Fahrzeugtypen', FAHRZEUGTYPEN, de.transportmittel.typ],
    ['Buchungsstatus', BUCHUNGSSTATUS_OPTIONS, de.buchung.status],
    ['Mailarten', EMAIL_TYP_OPTIONS, de.buchung.emailTyp],
    ['Rastplatz-Merkmale', RASTPLATZ_MERKMALE, de.rastplaetze.merkmal],
  ] as const)('%s: jeder gespeicherte Wert hat genau einen Text', (_name, werte, texte) => {
    expect(Object.keys(texte).sort()).toEqual([...werte].sort())
  })

  it('erkennt unbekannte Rastplatz-Merkmale', () => {
    expect(isRastplatzMerkmal('günstig')).toBe(true)
    expect(isRastplatzMerkmal('frei erfunden')).toBe(false)
  })

  it('benennt das Problem bei der Push-Einrichtung', () => {
    const diagnostics = {
      cloudflareContextAvailable: true,
      publicKeyFromProcessEnv: false,
      publicKeyFromCloudflareEnv: false,
      privateKeyFromProcessEnv: false,
      privateKeyFromCloudflareEnv: false,
      subjectFromProcessEnv: false,
      subjectFromCloudflareEnv: false,
    }
    expect(vapidSetupProblem({ privateKeyParseFailed: true })).toBe('privateKeyUngueltig')
    expect(vapidSetupProblem({ diagnostics })).toBe('schluesselNichtGelesen')
    expect(vapidSetupProblem({ diagnostics: { ...diagnostics, publicKeyFromCloudflareEnv: true } })).toBe('privateKeyFehlt')
    expect(vapidSetupProblem({})).toBe('nichtKonfiguriert')
  })

  it('meldet beim Buchungsabgleich den gespeicherten Status', () => {
    const { changes } = mergeStayBookingFields({ buchungsstatus: 'angefragt' }, { buchungsstatus: 'gebucht' })
    expect(changes).toEqual([{ field: 'buchungsstatus', previous: 'angefragt', next: 'gebucht' }])
  })
})
