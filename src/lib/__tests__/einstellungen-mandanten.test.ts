import type { DatabaseSync } from 'node:sqlite'
import type { D1Database } from '@cloudflare/workers-types'
import { beforeEach, describe, expect, it } from 'vitest'
import {
  APP_EINSTELLUNG,
  deleteAppEinstellung,
  getAppEinstellung,
  setAppEinstellung,
} from '@/lib/db/app-einstellungen'
import { getAttentionSnoozes, upsertAttentionSnooze } from '@/lib/db/attention'
import {
  ermittleImportTeam,
  ladeErlaubteAbsender,
  ladeKontoAbsender,
  ladeVerworfeneBuchungsmails,
  zaehleVerworfeneBuchungsmail,
} from '@/lib/booking-email-absender'
import { BESTAND_MANDANT_ID as A } from '@/lib/mandanten/bestand'
import { asD1, schemaDb } from './helpers/sqlite-d1'

/** Team-Trennung von Einstellungen, Absenderregeln und zurückgestellten Hinweisen (#403) */
const B = 'team-b'
const ABSENDER = APP_EINSTELLUNG.buchungsmailErlaubteAbsender
let raw: DatabaseSync
let db: D1Database

beforeEach(() => {
  raw = schemaDb()
  db = asD1(raw)
  raw.exec(`INSERT INTO mandanten (id, name) VALUES ('${B}', 'Zweites Team');`)
})

describe('Einstellungen je Team', () => {
  it('gleicher Schlüssel in zwei Teams, ohne sich zu überschreiben', async () => {
    await setAppEinstellung(db, A, ABSENDER, ['@platz-a.de'])
    expect(await getAppEinstellung(db, B, ABSENDER)).toBeNull()

    await setAppEinstellung(db, B, ABSENDER, ['@platz-b.de'])
    expect(await ladeErlaubteAbsender(db, A)).toEqual(['@platz-a.de'])
    expect(await ladeErlaubteAbsender(db, B)).toEqual(['@platz-b.de'])

    await deleteAppEinstellung(db, B, ABSENDER)
    expect(await ladeErlaubteAbsender(db, B)).toEqual([])
    expect(await ladeErlaubteAbsender(db, A)).toEqual(['@platz-a.de'])
  })

  it('Einstellungsseite zeigt nur Konten des Teams; der Empfang ermittelt das Team aus dem Absender', async () => {
    raw.exec(`
      INSERT INTO users (id, email, password_hash, role) VALUES
        ('u-a', 'anna@example.test', 'x', 'admin'),
        ('u-b', 'bert@example.test', 'x', 'admin');
      INSERT INTO mandant_mitglieder (user_id, mandant_id, rolle) VALUES
        ('u-a', '${A}', 'owner'),
        ('u-b', '${B}', 'owner');
    `)
    await setAppEinstellung(db, A, ABSENDER, ['@gemeinsam.de'])
    await setAppEinstellung(db, B, ABSENDER, ['@platz-b.de', '@gemeinsam.de', '@example.test'])

    expect(await ladeKontoAbsender(db, A)).toEqual(['anna@example.test'])
    expect(await ladeKontoAbsender(db, B)).toEqual(['bert@example.test'])

    // Konto-Adressen gehen vor (anna passt auch auf B's Domain-Regel)
    expect(await ermittleImportTeam(db, ['anna+caf_x@example.test', null])).toBe(A)
    expect(await ermittleImportTeam(db, ['bert@example.test'])).toBe(B)
    // Weiterleitung: Umschlag fremd, Kopf trifft die Liste von B
    expect(await ermittleImportTeam(db, ['fwd@fremd.de', 'Platz <info@platz-b.de>'])).toBe(B)
    // mehrdeutig bzw. unbekannt → kein Team
    expect(await ermittleImportTeam(db, ['buchung@gemeinsam.de'])).toBeNull()
    expect(await ermittleImportTeam(db, ['spam@fremd.de'])).toBeNull()
  })

  it('Gäste schicken keine Buchungsmails für das gastgebende Team', async () => {
    raw.exec(`
      INSERT INTO users (id, email, password_hash, role) VALUES ('u-g', 'gast@example.test', 'x', 'standard');
      INSERT INTO mandant_mitglieder (user_id, mandant_id, rolle) VALUES
        ('u-g', '${A}', 'guest'),
        ('u-g', '${B}', 'owner');
    `)
    expect(await ermittleImportTeam(db, ['gast@example.test'])).toBe(B)
  })

  it('Inhaber in zwei Teams: Konto nicht eindeutig → verworfen', async () => {
    raw.exec(`
      INSERT INTO users (id, email, password_hash, role) VALUES ('u-d', 'doppelt@example.test', 'x', 'admin');
      INSERT INTO mandant_mitglieder (user_id, mandant_id, rolle) VALUES
        ('u-d', '${A}', 'owner'),
        ('u-d', '${B}', 'admin');
    `)
    expect(await ermittleImportTeam(db, ['doppelt@example.test'])).toBeNull()
  })

  it('verworfene Mails zählen vorerst im Bestands-Team', async () => {
    await zaehleVerworfeneBuchungsmail(db, 'fremd.de')
    await zaehleVerworfeneBuchungsmail(db, 'spam.de')
    expect(await ladeVerworfeneBuchungsmails(db, A)).toMatchObject({ anzahl: 2, zuletztDomain: 'spam.de' })
    expect(await ladeVerworfeneBuchungsmails(db, B)).toBeNull()
  })
})

describe('Zurückgestellte Hinweise je Team', () => {
  it('Team B sieht und überschreibt die Zurückstellung von Team A nicht', async () => {
    expect(await upsertAttentionSnooze(db, A, 'wartung:f1', '2027-01-10')).toBe(true)
    expect(await getAttentionSnoozes(db, B)).toEqual(new Map())

    expect(await upsertAttentionSnooze(db, B, 'wartung:f1', '2027-02-01')).toBe(true)
    expect(await getAttentionSnoozes(db, A)).toEqual(new Map([['wartung:f1', '2027-01-10']]))
    expect(await getAttentionSnoozes(db, B)).toEqual(new Map([['wartung:f1', '2027-02-01']]))
    expect(raw.prepare('SELECT mandant_id AS m FROM attention_snooze ORDER BY m').all()).toEqual([
      { m: A },
      { m: B },
    ])
  })
})
