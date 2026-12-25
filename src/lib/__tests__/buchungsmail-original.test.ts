import type { DatabaseSync } from 'node:sqlite'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

/** #201: Original einer Buchungsmail lesen – Team, Urlaubszugriff, Schlüssel am Import (Altbestand) */
const state = vi.hoisted(() => ({
  db: null as unknown,
  objekte: new Map<string, string>(),
  role: 'owner' as string,
  mitreisenderId: null as string | null,
  mandantId: 'mandant_bestand',
  module: ['buchungsimport'] as string[],
}))
process.env.OPENROUTER_API_KEY = 'test-schluessel'

vi.mock('@/lib/db/client', async () => {
  const { teamBucket } = await vi.importActual<typeof import('@/lib/r2-team')>('@/lib/r2-team')
  const bucket = {
    get: async (key: string) => {
      const text = state.objekte.get(key)
      return text === undefined ? null : { body: new Response(text).body, size: new TextEncoder().encode(text).length }
    },
  }
  return {
    getDB: vi.fn(async () => state.db),
    getTeamR2: vi.fn(async (_env: unknown, m: string) => teamBucket(bucket as never, m)),
  }
})
vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }))
vi.mock('@/lib/api-auth', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api-auth')>()),
  requireAuth: vi.fn(async () => ({
    session: { id: 'u1' },
    userContext: {
      userId: 'u1',
      role: state.role,
      mitreisenderId: state.mitreisenderId,
      permissions: [],
      mandantId: state.mandantId,
      mandant: { id: state.mandantId, module: state.module },
    },
  })),
}))

import { GET as importLesen } from '@/app/api/booking-import/[id]/original/route'
import { GET } from '@/app/api/vacations/stays/[id]/emails/[emailId]/original/route'
import { confirmBookingImport, getEmailsForStay } from '@/lib/booking-db'
import { asD1, schemaDb } from './helpers/sqlite-d1'

const A = 'mandant_bestand'
const KEY = `m/${A}/booking-eml/p1.eml`
let raw: DatabaseSync

const lade = (stay: string, email: string) =>
  GET(new NextRequest(`https://x.test/api/vacations/stays/${stay}/emails/${email}/original`), {
    params: Promise.resolve({ id: stay, emailId: email }),
  })

beforeEach(() => {
  raw = schemaDb()
  state.db = asD1(raw)
  state.objekte = new Map([[KEY, 'Subject: Buchung\r\n\r\nHallo']])
  Object.assign(state, { role: 'owner', mitreisenderId: null, mandantId: A, module: ['buchungsimport'] })
  raw.exec(`INSERT INTO mandanten (id, name) VALUES ('team-b', 'Team B');
    INSERT INTO campingplaetze (id, name, land, ort, platz_typ, mandant_id) VALUES ('c1', 'Platz', 'Deutschland', 'Ort', 'Urlaubsplatz', '${A}');
    INSERT INTO urlaube (id, titel, startdatum, enddatum, mandant_id) VALUES ('v1', 'Urlaub', '2027-07-01', '2027-07-08', '${A}');
    INSERT INTO urlaub_campingplaetze (id, urlaub_id, campingplatz_id, mandant_id) VALUES ('s1', 'v1', 'c1', '${A}'), ('s2', 'v1', 'c1', '${A}');
    INSERT INTO booking_import_pending (id, mandant_id, status, quelle, r2_object_key) VALUES
      ('p1', '${A}', 'confirmed', 'email_forward', '${KEY}'), ('p2', '${A}', 'pending', 'email_forward', '${KEY}');
    INSERT INTO urlaub_campingplatz_emails (id, stay_id, import_pending_id, r2_object_key, inhalt_text, mandant_id) VALUES
      ('alt', 's1', 'p1', NULL, 'Text', '${A}'), ('ohne', 's1', NULL, NULL, 'Text', '${A}'),
      ('weg', 's1', NULL, 'm/${A}/booking-eml/fehlt.eml', 'Text', '${A}')`)
})

describe('Original einer Buchungsmail', () => {
  it('vor #201 zugeordnete Mail: Schlüssel kommt vom Import, Datei wird nur als Download geliefert', async () => {
    const res = await lade('s1', 'alt')
    expect(res.status).toBe(200)
    expect(await res.text()).toContain('Hallo')
    expect(res.headers.get('content-type')).toBe('message/rfc822')
    expect(res.headers.get('content-disposition')).toMatch(/^attachment/)
    expect(res.headers.get('cache-control')).toBe('private, no-store')
    expect(res.headers.get('x-content-type-options')).toBe('nosniff')
  })

  it.each([
    ['ohne Original', 's1', 'ohne'],
    ['Datei fehlt im Speicher', 's1', 'weg'],
    ['unbekannte Mail', 's1', 'nix'],
    ['Mail an einem anderen Aufenthalt', 's2', 'alt'],
  ])('%s → 404', async (_name, stay, email) => {
    expect((await lade(stay, email)).status).toBe(404)
  })

  it('anderes Team → 404', async () => {
    state.mandantId = 'team-b'
    expect((await lade('s1', 'alt')).status).toBe(404)
  })

  it('Mitglied ohne Teilnahme am Urlaub → 404', async () => {
    Object.assign(state, { role: 'member', mitreisenderId: 'm-fremd' })
    expect((await lade('s1', 'alt')).status).toBe(404)
  })

  it('Liste meldet, ob ein Original da ist, und gibt keinen Speicherschlüssel heraus', async () => {
    const mails = await getEmailsForStay(state.db as never, A, 's1')
    expect(Object.fromEntries(mails.map((m) => [m.id, m.hat_original]))).toEqual({ alt: true, ohne: false, weg: true })
    expect(JSON.stringify(mails)).not.toContain('booking-eml')
  })

  it('neue Zuordnung übernimmt den Schlüssel', async () => {
    const res = await confirmBookingImport(state.db as never, A, { pending_id: 'p2', urlaub_id: 'v1', stay_id: 's2', booking: {} })
    expect(res).toEqual({ stay_id: 's2' })
    expect(raw.prepare(`SELECT r2_object_key AS k FROM urlaub_campingplatz_emails WHERE stay_id = 's2'`).get()).toEqual({ k: KEY })
  })
})

describe('Original eines noch nicht zugeordneten Imports', () => {
  const ladeImport = (id: string) =>
    importLesen(new NextRequest(`https://x.test/api/booking-import/${id}/original`), { params: Promise.resolve({ id }) })

  it('liefert die Datei als Download', async () => {
    const res = await ladeImport('p2')
    expect(res.status).toBe(200)
    expect(await res.text()).toContain('Hallo')
    expect(res.headers.get('content-disposition')).toMatch(/^attachment/)
  })

  it('unbekannt, schon zugeordnet oder anderes Team → 404', async () => {
    expect((await ladeImport('nix')).status).toBe(404)
    expect((await ladeImport('p1')).status).toBe(404)
    state.mandantId = 'team-b'
    expect((await ladeImport('p2')).status).toBe(404)
  })

  it('ohne Recht für Buchungsimporte oder ohne Modul → 403', async () => {
    state.role = 'member'
    expect((await ladeImport('p2')).status).toBe(403)
    Object.assign(state, { role: 'owner', module: [] })
    expect((await ladeImport('p2')).status).toBe(403)
  })
})
