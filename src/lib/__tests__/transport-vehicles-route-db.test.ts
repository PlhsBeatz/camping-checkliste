import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import type { DatabaseSync } from 'node:sqlite'
import { asD1, schemaDb } from './helpers/sqlite-d1'

/** POST/GET /api/transport-vehicles mit aktivem Team gegen das echte Schema (#403) */
const state = vi.hoisted(() => ({ db: null as unknown }))

vi.mock('@/lib/api-auth', () => ({
  requireAuth: vi.fn(async () => ({
    session: { id: 'u1' },
    userContext: {
      userId: 'u1',
      role: 'admin',
      mitreisenderId: null,
      mandantId: 'mandant_bestand',
      mandant: { id: 'mandant_bestand' },
    },
  })),
  requireAdmin: () => null,
}))
vi.mock('@/lib/db/client', () => ({ getDB: vi.fn(async () => state.db) }))

import { POST, GET } from '@/app/api/transport-vehicles/route'

let raw: DatabaseSync

beforeEach(() => {
  raw = schemaDb()
  state.db = asD1(raw)
  raw.exec(`INSERT INTO mitreisenden_gruppe (id, name) VALUES ('g1', 'Familie');`)
})

function post(body: Record<string, unknown>) {
  return POST(
    new NextRequest('https://x.test/api/transport-vehicles', { method: 'POST', body: JSON.stringify(body) }),
    { params: Promise.resolve({}) }
  )
}

describe('POST /api/transport-vehicles (echte DB)', () => {
  it('legt ein Fahrzeug wie aus dem Formular an', async () => {
    const res = await post({
      name: 'Wohnwagen',
      fahrzeugtyp: 'wohnwagen',
      hersteller: null,
      modell: null,
      baujahr: null,
      laengeM: null,
      breiteM: null,
      icon: 'caravan',
      eigengewicht: 1200,
      zulGesamtgewicht: 1500,
      aktivVon: null,
      aktivBis: null,
      traegerTransportId: null,
      maxStuetzlast: null,
      gruppeId: 'g1',
      urlaubStandard: true,
    })
    const json = await res.json()
    expect(json).toMatchObject({ success: true })
    const list = await GET(new NextRequest('https://x.test/api/transport-vehicles'), { params: Promise.resolve({}) })
    expect(((await list.json()) as { data: unknown[] }).data).toHaveLength(1)
  })
})
