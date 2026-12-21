import type { DatabaseSync } from 'node:sqlite'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { BESTAND_MANDANT_ID as A } from '@/lib/mandanten/bestand'
import { asD1, schemaDb } from './helpers/sqlite-d1'

/** Gemeinsamer Wohnwagen-Katalog: Teams ändern ihn nicht, Fahrzeuge bekommen Kopien (Sicherheitsreview #417) */
const state = vi.hoisted(() => ({ db: null as unknown, bucket: null as unknown }))
vi.mock('@/lib/db/client', async () => {
  const { teamBucket } = await vi.importActual<typeof import('@/lib/r2-team')>('@/lib/r2-team')
  return {
    getDB: vi.fn(async () => state.db),
    getCampingPhotosR2: vi.fn(async () => state.bucket),
    getTeamR2: vi.fn(async (_env: unknown, m: string) => teamBucket(state.bucket as never, m)),
  }
})
vi.mock('@/lib/wohnwagen-katalog-research', async (orig) => ({
  ...(await orig<typeof import('@/lib/wohnwagen-katalog-research')>()),
  fetchAndProcessFloorplan: vi.fn(async () => ({
    data: new TextEncoder().encode('Neues Bild'),
    contentType: 'image/webp',
    sourceUrl: 'https://bild.example.test/g.webp',
    warning: null,
  })),
}))

import { COOKIE_NAME, createToken } from '@/lib/auth'
import { POST as uebernehmen } from '@/app/api/transport-vehicles/katalog-apply-image/route'
import { DELETE as fahrzeugLoeschen } from '@/app/api/transport-vehicles/route'

const B = 'team-b'
const KATALOG_BILD = 'wwk/k1/grundriss-alt.webp'
let raw: DatabaseSync
const objekte = new Map<string, Uint8Array>()
const text = (k: string) => (objekte.has(k) ? new TextDecoder().decode(objekte.get(k)) : undefined)

beforeAll(() => {
  process.env.JWT_SECRET = 'test-geheimnis-mit-mindestens-32-zeichen!!'
})

beforeEach(() => {
  raw = schemaDb()
  raw.exec(`
    INSERT INTO mandanten (id, name) VALUES ('${B}', 'Team B');
    INSERT INTO users (id, email, password_hash, role) VALUES ('u-b', 'b@example.test', 'x', 'standard');
    INSERT INTO mandant_mitglieder (user_id, mandant_id, rolle) VALUES ('u-b', '${B}', 'owner');
    INSERT INTO wohnwagen_katalog (id, hersteller, modell, laenge_m, breite_m, r2_object_key, content_type)
      VALUES ('k1', 'Hersteller', 'Modell', 7, 2.3, '${KATALOG_BILD}', 'image/webp'),
             ('k2', 'Hersteller', 'Ohne Bild', 6, 2.2, NULL, NULL);
    INSERT INTO transportmittel (id, name, zul_gesamtgewicht, eigengewicht, mandant_id) VALUES
      ('t-a', 'Wagen A', 1, 1, '${A}'), ('t-b', 'Wagen B', 1, 1, '${B}');
  `)
  state.db = asD1(raw)
  objekte.clear()
  objekte.set(KATALOG_BILD, new TextEncoder().encode('Katalog-Bild'))
  state.bucket = {
    get: vi.fn(async (k: string) => {
      const d = objekte.get(k)
      return d ? { body: d, size: d.byteLength, httpMetadata: { contentType: 'image/webp' }, arrayBuffer: async () => d.slice().buffer } : null
    }),
    put: vi.fn(async (k: string, d: Uint8Array | ArrayBuffer) => {
      objekte.set(k, d instanceof Uint8Array ? d : new Uint8Array(d))
    }),
    delete: vi.fn(async (keys: string | string[]) => {
      for (const k of Array.isArray(keys) ? keys : [keys]) objekte.delete(k)
    }),
    list: vi.fn(async ({ prefix }: { prefix: string }) => ({
      objects: [...objekte.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })),
      truncated: false,
    })),
  }
})

const sitzung = async () => `${COOKIE_NAME}=${await createToken({ id: 'u-b', email: 'b@example.test', mandantId: B }, 0)}`
const ctx = { params: Promise.resolve({}) }

async function post(body: Record<string, unknown>) {
  const res = await uebernehmen(
    new NextRequest('https://x.test/api/transport-vehicles/katalog-apply-image', {
      method: 'POST',
      body: JSON.stringify(body),
      headers: { cookie: await sitzung(), 'content-type': 'application/json' },
    }),
    ctx
  )
  return { status: res.status, json: (await res.json()) as { code?: string; data?: { cleared?: boolean } } }
}

const fahrzeugBild = (id: string) =>
  (raw.prepare('SELECT grundriss_bild_r2_key AS k FROM transportmittel WHERE id = ?').get(id) as { k: string | null }).k
const katalogBild = (id: string) =>
  (raw.prepare('SELECT r2_object_key AS k FROM wohnwagen_katalog WHERE id = ?').get(id) as { k: string | null }).k

describe('Katalog-Bild übernehmen', () => {
  it('„Behalten“ kopiert das Katalog-Bild ins Team', async () => {
    expect((await post({ katalogId: 'k1', applyToTransportId: 't-b', mode: 'keep' })).status).toBe(200)
    const key = fahrzeugBild('t-b')!
    expect(key.startsWith(`m/${B}/grundriss/t-b/`)).toBe(true)
    expect(text(key)).toBe('Katalog-Bild')
    expect(katalogBild('k1')).toBe(KATALOG_BILD)
  })

  it('neues Bild per URL: Kopie im Team, Katalog-Bild bleibt unverändert', async () => {
    expect((await post({ katalogId: 'k1', applyToTransportId: 't-b', mode: 'url', imageUrl: 'https://bild.example.test/g.webp' })).status).toBe(200)
    expect(text(fahrzeugBild('t-b')!)).toBe('Neues Bild')
    expect(katalogBild('k1')).toBe(KATALOG_BILD)
    expect(text(KATALOG_BILD)).toBe('Katalog-Bild')
    expect([...objekte.keys()].filter((k) => k.startsWith('wwk/k1/'))).toEqual([KATALOG_BILD])
  })

  it('ein Katalogeintrag ohne Bild wird ergänzt', async () => {
    expect((await post({ katalogId: 'k2', applyToTransportId: 't-b', mode: 'url', imageUrl: 'https://bild.example.test/g.webp' })).status).toBe(200)
    expect(katalogBild('k2')!.startsWith('wwk/k2/')).toBe(true)
    expect(fahrzeugBild('t-b')!.startsWith(`m/${B}/grundriss/t-b/`)).toBe(true)
  })

  it('ohne Fahrzeug wird kein vorhandenes Katalog-Bild ersetzt oder gelöscht', async () => {
    expect((await post({ katalogId: 'k1', mode: 'url', imageUrl: 'https://bild.example.test/g.webp' })).json.code).toBe('conflict')
    expect((await post({ katalogId: 'k1', mode: 'clear' })).json.code).toBe('conflict')
    expect((await post({ katalogId: 'k1', mode: 'reprocess-existing' })).json.code).toBe('conflict')
    expect(katalogBild('k1')).toBe(KATALOG_BILD)
    expect(text(KATALOG_BILD)).toBe('Katalog-Bild')
  })

  it('„Entfernen“ löscht nur das Bild des Fahrzeugs, nicht das Katalog-Bild', async () => {
    await post({ katalogId: 'k1', applyToTransportId: 't-b', mode: 'keep' })
    const kopie = fahrzeugBild('t-b')!
    const res = await post({ katalogId: 'k1', applyToTransportId: 't-b', mode: 'clear' })
    expect(res.json.data?.cleared).toBe(true)
    expect(fahrzeugBild('t-b')).toBeNull()
    expect(objekte.has(kopie)).toBe(false)
    expect(katalogBild('k1')).toBe(KATALOG_BILD)
    expect(text(KATALOG_BILD)).toBe('Katalog-Bild')
  })

  it('Fahrzeug eines anderen Teams: 404, nichts geändert', async () => {
    expect((await post({ katalogId: 'k1', applyToTransportId: 't-a', mode: 'keep' })).status).toBe(404)
    expect(fahrzeugBild('t-a')).toBeNull()
  })

  it('Fahrzeug löschen entfernt seine Kopien im Team', async () => {
    await post({ katalogId: 'k1', applyToTransportId: 't-b', mode: 'keep' })
    const kopie = fahrzeugBild('t-b')!
    const res = await fahrzeugLoeschen(
      new NextRequest('https://x.test/api/transport-vehicles?id=t-b', { method: 'DELETE', headers: { cookie: await sitzung() } }),
      ctx
    )
    expect(res.status).toBe(200)
    expect(objekte.has(kopie)).toBe(false)
    expect(text(KATALOG_BILD)).toBe('Katalog-Bild')
  })
})
