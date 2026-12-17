import type { DatabaseSync } from 'node:sqlite'
import { beforeEach, describe, expect, it } from 'vitest'
import { BESTAND_MANDANT_ID as A } from '@/lib/mandanten/bestand'
import {
  buchungsmailAdresse,
  erneuereBuchungsmailToken,
  ladeOderErzeugeBuchungsmailToken,
  neuesBuchungsmailToken,
  teamZuBuchungsmailToken,
  tokenAusEmpfaenger,
} from '@/lib/buchungsmail-adresse'
import { ladeVerworfeneBuchungsmails, ordneBuchungsmailZu, zaehleVerworfeneBuchungsmail } from '@/lib/booking-email-absender'
import { APP_EINSTELLUNG, setAppEinstellung } from '@/lib/db/app-einstellungen'
import { asD1, schemaDb } from './helpers/sqlite-d1'

/** Import-Adresse je Team (#409) */
const B = 'team-b'
let raw: DatabaseSync
const db = () => asD1(raw)

beforeEach(() => {
  raw = schemaDb()
  raw.exec(`
    INSERT INTO mandanten (id, name) VALUES ('${B}', 'Team B');
    INSERT INTO users (id, email, password_hash, role) VALUES ('u-d', 'doppelt@example.test', 'x', 'admin');
    INSERT INTO mandant_mitglieder (user_id, mandant_id, rolle) VALUES ('u-d', '${A}', 'owner'), ('u-d', '${B}', 'owner');
  `)
})

describe('Adresse und Token', () => {
  it('erzeugt Tokens aus Kleinbuchstaben und Ziffern', () => {
    const t = neuesBuchungsmailToken()
    expect(t).toMatch(/^[a-z2-9]{12}$/)
    expect(neuesBuchungsmailToken()).not.toBe(t)
  })

  it('liest das Token aus der Empfängeradresse', () => {
    expect(tokenAusEmpfaenger('buchung+abcd2345efgh@example.de')).toBe('abcd2345efgh')
    expect(tokenAusEmpfaenger('Import <Buchung+ABCD2345EFGH@Example.de>')).toBe('abcd2345efgh')
    expect(tokenAusEmpfaenger('buchung@example.de')).toBeNull()
    expect(tokenAusEmpfaenger('buchung+x@example.de')).toBeNull()
    expect(tokenAusEmpfaenger(null)).toBeNull()
  })

  it('baut die Team-Adresse aus der Basis', () => {
    expect(buchungsmailAdresse('buchung@example.de', 'abc12345')).toBe('buchung+abc12345@example.de')
    expect(buchungsmailAdresse('Buchung+alt@Example.de', 'abc12345')).toBe('buchung+abc12345@example.de')
    expect(buchungsmailAdresse('', 'abc12345')).toBeNull()
    expect(buchungsmailAdresse(undefined, 'abc12345')).toBeNull()
  })

  it('legt das Token einmal an, findet das Team und erneuert es', async () => {
    const t1 = await ladeOderErzeugeBuchungsmailToken(db(), A)
    expect(t1).toBeTruthy()
    expect(await ladeOderErzeugeBuchungsmailToken(db(), A)).toBe(t1)
    expect(await teamZuBuchungsmailToken(db(), t1!)).toBe(A)
    const t2 = await erneuereBuchungsmailToken(db(), A)
    expect(t2).not.toBe(t1)
    expect(await teamZuBuchungsmailToken(db(), t1!)).toBeNull()
    expect(await teamZuBuchungsmailToken(db(), t2)).toBe(A)
    expect(await ladeOderErzeugeBuchungsmailToken(db(), 'gibt-es-nicht')).toBeNull()
  })

  it('gesperrtes Team nimmt keine Mails an', async () => {
    const t = await ladeOderErzeugeBuchungsmailToken(db(), B)
    raw.exec(`UPDATE mandanten SET status = 'gesperrt' WHERE id = '${B}'`)
    expect(await teamZuBuchungsmailToken(db(), t!)).toBeNull()
  })
})

describe('ordneBuchungsmailZu', () => {
  it('mit Token: Team der Adresse, auch für Inhaber in zwei Teams', async () => {
    const tA = await ladeOderErzeugeBuchungsmailToken(db(), A)
    const tB = await ladeOderErzeugeBuchungsmailToken(db(), B)
    expect(await ordneBuchungsmailZu(db(), `buchung+${tA}@example.de`, ['doppelt@example.test'])).toEqual({
      ok: true,
      mandantId: A,
    })
    expect(await ordneBuchungsmailZu(db(), `buchung+${tB}@example.de`, ['doppelt@example.test'])).toEqual({
      ok: true,
      mandantId: B,
    })
    // Ohne Token bleibt es mehrdeutig
    expect(await ordneBuchungsmailZu(db(), 'buchung@example.de', ['doppelt@example.test'])).toMatchObject({
      ok: false,
      zaehlenIn: A,
    })
  })

  it('mit Token: nur Absender dieses Teams, eine Regel in einem anderen Team zählt nicht', async () => {
    const tA = await ladeOderErzeugeBuchungsmailToken(db(), A)
    await setAppEinstellung(db(), B, APP_EINSTELLUNG.buchungsmailErlaubteAbsender, ['@platz.de'])
    expect(await ordneBuchungsmailZu(db(), `buchung+${tA}@example.de`, ['info@platz.de'])).toEqual({
      ok: false,
      grund: 'absender_unbekannt',
      zaehlenIn: A,
    })
    await setAppEinstellung(db(), A, APP_EINSTELLUNG.buchungsmailErlaubteAbsender, ['@platz.de'])
    expect(await ordneBuchungsmailZu(db(), `buchung+${tA}@example.de`, ['info@platz.de'])).toEqual({
      ok: true,
      mandantId: A,
    })
  })

  it('unbekanntes Token: verworfen, ohne Zähler in einem Team', async () => {
    expect(await ordneBuchungsmailZu(db(), 'buchung+unbekannt99@example.de', ['doppelt@example.test'])).toEqual({
      ok: false,
      grund: 'token_unbekannt',
      zaehlenIn: null,
    })
  })

  it('verworfene Mails zählen im Team der Adresse', async () => {
    await zaehleVerworfeneBuchungsmail(db(), 'spam.de', B)
    expect(await ladeVerworfeneBuchungsmails(db(), B)).toMatchObject({ anzahl: 1, zuletztDomain: 'spam.de' })
    expect(await ladeVerworfeneBuchungsmails(db(), A)).toBeNull()
  })
})
