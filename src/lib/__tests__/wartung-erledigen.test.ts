import type { DatabaseSync } from 'node:sqlite'
import type { D1Database } from '@cloudflare/workers-types'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  addFaelligkeitHistorie,
  createFaelligkeit,
  deleteFaelligkeitHistorie,
  erinnerungZuruecksetzen,
  getFaelligkeit,
  getFaelligkeiten,
  listFaelligkeitenDueForPush,
  updateFaelligkeit,
} from '@/lib/db/wartung'
import { upsertAttentionSnooze } from '@/lib/db/attention'
import { processWartungFaelligkeitPush } from '@/lib/wartung-push-reminders'
import { sendePushJeSprache } from '@/lib/push-je-sprache'
import type { PushNotificationPayload } from '@/lib/push-notifications'
import { BESTAND_MANDANT_ID as A } from '@/lib/mandanten/bestand'
import { asD1, schemaDb } from './helpers/sqlite-d1'

vi.mock('@/lib/push-je-sprache', () => ({ sendePushJeSprache: vi.fn(async () => ({ sent: 1 })) }))

let raw: DatabaseSync
let db: D1Database

beforeEach(() => {
  raw = schemaDb()
  db = asD1(raw)
  vi.mocked(sendePushJeSprache).mockClear()
})

async function gaspruefung() {
  const f = await createFaelligkeit(db, A, {
    name: 'Gasprüfung',
    typ: 'intervall',
    letzte_erledigung_am: '2024-08-10',
    intervall_einheit: 'jahre',
    intervall_wert: 2,
    warnung_tage_vorher: 30,
    sicherheitsrelevant: true,
  })
  return f!
}

async function versicherung() {
  const f = await createFaelligkeit(db, A, { name: 'Versicherung', typ: 'festes_datum', gueltig_bis: '2026-08-10' })
  return f!
}

describe('Erledigt und gesehen', () => {
  it('„gesehen“ verschiebt den Termin nicht, „erledigt“ schon', async () => {
    const f = await gaspruefung()
    await addFaelligkeitHistorie(db, A, { faelligkeit_id: f.id, ereignis_typ: 'quittiert', datum: '2026-07-14' })
    expect((await getFaelligkeit(db, A, f.id))?.naechste_faelligkeit).toBe('2026-08-10')
    await addFaelligkeitHistorie(db, A, { faelligkeit_id: f.id, ereignis_typ: 'erledigt', datum: '2026-07-20' })
    expect((await getFaelligkeit(db, A, f.id))?.naechste_faelligkeit).toBe('2028-07-20')
  })

  it('gelöschtes „erledigt“ stellt den beim Anlegen eingetragenen Stand wieder her', async () => {
    const f = await gaspruefung()
    const h = await addFaelligkeitHistorie(db, A, { faelligkeit_id: f.id, ereignis_typ: 'erledigt', datum: '2026-07-20' })
    await deleteFaelligkeitHistorie(db, A, h!.id)
    expect((await getFaelligkeit(db, A, f.id))?.naechste_faelligkeit).toBe('2026-08-10')
  })

  it('einmaliger Termin ist nach „erledigt“ fertig und lässt sich zurückholen', async () => {
    const f = await versicherung()
    const h = await addFaelligkeitHistorie(db, A, { faelligkeit_id: f.id, ereignis_typ: 'erledigt', datum: '2026-08-12' })
    expect(await getFaelligkeiten(db, A)).toEqual([])
    await deleteFaelligkeitHistorie(db, A, h!.id)
    expect((await getFaelligkeiten(db, A)).map((x) => x.naechste_faelligkeit)).toEqual(['2026-08-10'])
  })

  it('einmaliger Termin mit neuem Datum bleibt offen', async () => {
    const f = await versicherung()
    await addFaelligkeitHistorie(db, A, {
      faelligkeit_id: f.id, ereignis_typ: 'erledigt', datum: '2026-08-12', gueltig_bis: '2027-08-10',
    })
    expect((await getFaelligkeiten(db, A)).map((x) => x.naechste_faelligkeit)).toEqual(['2027-08-10'])
  })
})

describe('Benachrichtigungen', () => {
  const namen = () =>
    vi.mocked(sendePushJeSprache).mock.calls.map((c) => {
      const p = (c[3] as (l: 'de') => PushNotificationPayload)('de')
      return `${p.title}|${p.body}`
    })

  beforeEach(() => {
    raw.exec(`
      INSERT INTO users (id, email, password_hash, role, push_notifications_enabled) VALUES ('u', 'a@example.test', 'x', 'admin', 1);
      INSERT INTO mandant_mitglieder (user_id, mandant_id, rolle) VALUES ('u', '${A}', 'admin') ON CONFLICT DO NOTHING;
      INSERT INTO push_subscriptions (id, user_id, endpoint, subscription_json) VALUES ('p', 'u', 'https://push.example.test/a', '{}');
    `)
  })

  it('meldet vorher, am Tag selbst und eine Woche danach, sonst nicht', async () => {
    await gaspruefung()
    const gemeldet: string[] = []
    for (const tag of ['2026-07-10', '2026-07-11', '2026-07-12', '2026-08-10', '2026-08-11', '2026-08-17', '2026-08-18']) {
      vi.mocked(sendePushJeSprache).mockClear()
      await processWartungFaelligkeitPush(db, A, tag)
      if (namen().length) gemeldet.push(tag)
    }
    expect(gemeldet).toEqual(['2026-07-11', '2026-08-10', '2026-08-17'])
  })

  it('nennt einen Termin im gemeinsamen Push nur einmal', async () => {
    await gaspruefung()
    await processWartungFaelligkeitPush(db, A, '2026-08-10')
    expect(namen()).toHaveLength(1)
    expect(namen()[0]).toContain('Gasprüfung')
  })

  it('„Später erinnern“ schweigt bis zum gewählten Tag und meldet sich dann', async () => {
    const f = await gaspruefung()
    await processWartungFaelligkeitPush(db, A, '2026-07-11')
    await upsertAttentionSnooze(db, A, `wartung:${f.id}`, '2026-07-20')
    await erinnerungZuruecksetzen(db, A, f.id)
    expect((await getFaelligkeit(db, A, f.id))?.erinnern_ab).toBe('2026-07-20')
    expect(await listFaelligkeitenDueForPush(db, A, '2026-07-19')).toEqual([])
    expect((await listFaelligkeitenDueForPush(db, A, '2026-07-20')).map((x) => x.id)).toEqual([f.id])
  })

  it('nach geändertem Datum wird wieder erinnert', async () => {
    const f = await versicherung()
    await processWartungFaelligkeitPush(db, A, '2026-08-10')
    await updateFaelligkeit(db, A, f.id, { gueltig_bis: '2026-09-10' })
    expect((await listFaelligkeitenDueForPush(db, A, '2026-08-20')).map((x) => x.id)).toEqual([f.id])
  })
})
