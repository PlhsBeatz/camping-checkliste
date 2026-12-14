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
  ladeAbsenderRegelnAlleTeams,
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

  it('Einstellungsseite zeigt nur Konten des Teams; der Empfang prüft gegen alle Teams', async () => {
    raw.exec(`
      INSERT INTO users (id, email, password_hash, role) VALUES
        ('u-a', 'anna@example.test', 'x', 'admin'),
        ('u-b', 'bert@example.test', 'x', 'admin');
      INSERT INTO mandant_mitglieder (user_id, mandant_id, rolle) VALUES
        ('u-a', '${A}', 'owner'),
        ('u-b', '${B}', 'owner');
    `)
    await setAppEinstellung(db, B, ABSENDER, ['@platz-b.de'])

    expect(await ladeKontoAbsender(db, A)).toEqual(['anna@example.test'])
    expect(await ladeKontoAbsender(db, B)).toEqual(['bert@example.test'])
    expect((await ladeAbsenderRegelnAlleTeams(db)).sort()).toEqual([
      '@platz-b.de',
      'anna@example.test',
      'bert@example.test',
    ])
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
