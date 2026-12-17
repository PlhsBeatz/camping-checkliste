import type { DatabaseSync } from 'node:sqlite'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { BESTAND_MANDANT_ID as A } from '@/lib/mandanten/bestand'
import { asD1, schemaDb } from './helpers/sqlite-d1'

/** Entfernen in der Packliste nur für den eigenen Haushalt (aus #406 übernommen, für alle Mitglieder) */
const state = vi.hoisted(() => ({ db: null as unknown }))
vi.mock('@/lib/db/client', () => ({ getDB: vi.fn(async () => state.db) }))
vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }))
vi.mock('@opennextjs/cloudflare', () => ({ getCloudflareContext: vi.fn(async () => ({ env: {} })) }))
vi.mock('@/lib/packing-sync', () => ({ notifyPackingSyncChange: vi.fn(async () => {}) }))
vi.mock('@/lib/integration-events', () => ({ notifyIntegrationChange: vi.fn(async () => {}) }))

import { COOKIE_NAME, createToken } from '@/lib/auth'
import { canDeletePackingItem, canRemovePackAssignment } from '@/lib/faehigkeiten'
import { DELETE as eintragLoeschen } from '@/app/api/packing-items/route'
import { POST as batchLoeschen } from '@/app/api/packing-items/batch-delete/route'
import { DELETE as zuordnungEntfernen } from '@/app/api/packing-items/remove-mitreisender/route'
import { POST as batchZuordnungEntfernen } from '@/app/api/packing-items/batch-remove-mitreisender/route'

let raw: DatabaseSync

beforeAll(() => {
  process.env.JWT_SECRET = 'test-geheimnis-mit-mindestens-32-zeichen!!'
})

beforeEach(() => {
  raw = schemaDb()
  raw.exec(`
    INSERT INTO mitreisenden_gruppe (id, name) VALUES ('g-eigen', 'Eigen'), ('g-fremd', 'Fremd');
    INSERT INTO mitreisende (id, name, gruppe_id, personentyp) VALUES
      ('m-ich', 'Ich', 'g-eigen', 'erwachsen'), ('m-kind', 'Kind', 'g-eigen', 'kind'), ('m-fremd', 'Fremd', 'g-fremd', 'erwachsen');
    INSERT INTO users (id, email, password_hash, role) VALUES ('u-ich', 'ich@example.test', 'x', 'standard'), ('u-admin', 'admin@example.test', 'x', 'standard');
    INSERT INTO mandant_mitglieder (user_id, mandant_id, rolle, mitreisender_id) VALUES
      ('u-ich', '${A}', 'member', 'm-ich'), ('u-admin', '${A}', 'admin', NULL);
    INSERT INTO urlaube (id, titel, startdatum, enddatum, reiseziel_name) VALUES ('v1', 'Sommer', '2027-07-01', '2027-07-10', 'See');
    INSERT INTO urlaub_mitreisende (urlaub_id, mitreisender_id) VALUES ('v1', 'm-ich'), ('v1', 'm-kind'), ('v1', 'm-fremd');
    INSERT INTO packlisten (id, urlaub_id) VALUES ('p1', 'v1');
    INSERT INTO hauptkategorien (id, titel) VALUES ('hk', 'Küche');
    INSERT INTO kategorien (id, titel, hauptkategorie_id) VALUES ('k', 'Geschirr', 'hk');
    INSERT INTO ausruestungsgegenstaende (id, was, kategorie_id, status, is_standard, mitreisenden_typ) VALUES
      ('a-person', 'Teller', 'k', 'Normal', 0, 'alle'), ('a-person2', 'Becher', 'k', 'Normal', 0, 'alle'),
      ('a-pauschal', 'Topf', 'k', 'Normal', 0, 'pauschal');
    INSERT INTO packlisten_eintraege (id, packliste_id, gegenstand_id, anzahl, gepackt) VALUES
      ('e-eigen', 'p1', 'a-person', 1, 0), ('e-gemischt', 'p1', 'a-person2', 1, 0), ('e-pauschal', 'p1', 'a-pauschal', 1, 0);
    INSERT INTO packlisten_eintrag_mitreisende (packlisten_eintrag_id, mitreisender_id) VALUES
      ('e-eigen', 'm-ich'), ('e-eigen', 'm-kind'), ('e-gemischt', 'm-ich'), ('e-gemischt', 'm-fremd');
  `)
  state.db = asD1(raw)
})

const cookie = async (userId: string) =>
  `${COOKIE_NAME}=${await createToken({ id: userId, email: `${userId}@example.test`, mandantId: A }, 0)}`

const anfrage = async (userId: string, url: string, method: string, body?: unknown) =>
  new NextRequest(`https://x.test${url}`, {
    method,
    headers: { 'content-type': 'application/json', cookie: await cookie(userId) },
    body: body === undefined ? undefined : JSON.stringify(body),
  })

const ctx = { params: Promise.resolve({}) }
const gibt = (id: string) => raw.prepare('SELECT COUNT(*) AS n FROM packlisten_eintraege WHERE id = ?').get(id) as { n: number }
const zuordnungen = (id: string) =>
  (raw.prepare('SELECT mitreisender_id AS m FROM packlisten_eintrag_mitreisende WHERE packlisten_eintrag_id = ? ORDER BY m').all(id) as { m: string }[]).map((r) => r.m)

describe('Regel (faehigkeiten)', () => {
  const ich = { role: 'member' as const, personentyp: 'erwachsen' as const, gruppeId: 'g-eigen', mitreisenderId: 'm-ich' }
  const eigen = { id: 'm-kind', personentyp: 'kind' as const, gruppe_id: 'g-eigen' }
  const fremd = { id: 'm-fremd', personentyp: 'erwachsen' as const, gruppe_id: 'g-fremd' }
  const teilnehmer = ['m-ich', 'm-kind', 'm-fremd']

  it('ganzer Eintrag: nur wenn alle Personen zum eigenen Haushalt gehören', () => {
    expect(canDeletePackingItem(ich, { pauschal: false, mitreisende: [eigen] }, teilnehmer)).toBe(true)
    expect(canDeletePackingItem(ich, { pauschal: false, mitreisende: [eigen, fremd] }, teilnehmer)).toBe(false)
    expect(canDeletePackingItem(ich, { pauschal: true, mitreisende: [] }, teilnehmer)).toBe(false)
    expect(canDeletePackingItem({ ...ich, permissions: ['can_edit_pauschal_entries'] }, { pauschal: true, mitreisende: [] }, teilnehmer)).toBe(true)
    expect(canDeletePackingItem({ role: 'admin' }, { pauschal: false, mitreisende: [fremd] }, teilnehmer)).toBe(true)
  })

  it('Zuordnung: eigener Haushalt ja, fremder nein', () => {
    expect(canRemovePackAssignment(ich, eigen, teilnehmer)).toBe(true)
    expect(canRemovePackAssignment(ich, fremd, teilnehmer)).toBe(false)
  })

  it('ohne Haushalt: nur die eigene Person', () => {
    const ohne = { ...ich, gruppeId: null }
    const selbst = { id: 'm-ich', personentyp: 'erwachsen' as const, gruppe_id: null }
    expect(canRemovePackAssignment(ohne, selbst, teilnehmer)).toBe(true)
    expect(canRemovePackAssignment(ohne, eigen, teilnehmer)).toBe(false)
    expect(canRemovePackAssignment(ohne, selbst, ['m-kind'])).toBe(false)
  })
})

describe('Routen', () => {
  it('Mitglied löscht Eintrag des eigenen Haushalts, nicht gemischte oder pauschale', async () => {
    expect((await eintragLoeschen(await anfrage('u-ich', '/api/packing-items?id=e-gemischt', 'DELETE'), ctx)).status).toBe(403)
    expect((await eintragLoeschen(await anfrage('u-ich', '/api/packing-items?id=e-pauschal', 'DELETE'), ctx)).status).toBe(403)
    expect(gibt('e-gemischt').n + gibt('e-pauschal').n).toBe(2)
    expect((await eintragLoeschen(await anfrage('u-ich', '/api/packing-items?id=e-eigen', 'DELETE'), ctx)).status).toBe(200)
    expect(gibt('e-eigen').n).toBe(0)
  })

  it('batch-delete: ein fremder Eintrag sperrt die ganze Anfrage; Admin darf alles', async () => {
    const res = await batchLoeschen(await anfrage('u-ich', '/api/packing-items/batch-delete', 'POST', { vacationId: 'v1', itemIds: ['e-eigen', 'e-gemischt'] }), ctx)
    expect(res.status).toBe(403)
    expect(gibt('e-eigen').n).toBe(1)
    const admin = await batchLoeschen(await anfrage('u-admin', '/api/packing-items/batch-delete', 'POST', { vacationId: 'v1', itemIds: ['e-gemischt', 'e-pauschal'] }), ctx)
    expect(admin.status).toBe(200)
    expect(gibt('e-gemischt').n + gibt('e-pauschal').n).toBe(0)
  })

  it('Zuordnung entfernen: eigene Person ja, fremde nein (einzeln und als Batch)', async () => {
    const fremd = await zuordnungEntfernen(await anfrage('u-ich', '/api/packing-items/remove-mitreisender?packingItemId=e-gemischt&mitreisenderId=m-fremd', 'DELETE'), ctx)
    expect(fremd.status).toBe(403)
    const eigen = await zuordnungEntfernen(await anfrage('u-ich', '/api/packing-items/remove-mitreisender?packingItemId=e-gemischt&mitreisenderId=m-ich', 'DELETE'), ctx)
    expect(eigen.status).toBe(200)
    expect(zuordnungen('e-gemischt')).toEqual(['m-fremd'])

    const batch = await batchZuordnungEntfernen(
      await anfrage('u-ich', '/api/packing-items/batch-remove-mitreisender', 'POST', {
        vacationId: 'v1',
        removals: [{ packingItemId: 'e-eigen', mitreisenderId: 'm-kind' }, { packingItemId: 'e-gemischt', mitreisenderId: 'm-fremd' }],
      }),
      ctx
    )
    expect(batch.status).toBe(403)
    expect(zuordnungen('e-eigen')).toEqual(['m-ich', 'm-kind'])
  })
})
