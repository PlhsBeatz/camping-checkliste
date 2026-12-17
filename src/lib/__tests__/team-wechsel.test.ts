import type { DatabaseSync } from 'node:sqlite'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { BESTAND_MANDANT_ID as A } from '@/lib/mandanten/bestand'
import { asD1, schemaDb } from './helpers/sqlite-d1'

/** Mehrere Mitgliedschaften und Teamwechsel (#405) */
const state = vi.hoisted(() => ({ db: null as unknown }))
vi.mock('@/lib/db/client', () => ({ getDB: vi.fn(async () => state.db) }))
vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }))

import { COOKIE_NAME, createToken, verifyToken } from '@/lib/auth'
import { getBenutzerMitMitgliedschaft, listEigeneMitgliedschaften } from '@/lib/db/mitgliedschaften'
import { POST } from '@/app/api/auth/team-wechseln/route'

let raw: DatabaseSync

beforeAll(() => {
  process.env.JWT_SECRET = 'test-geheimnis-mit-mindestens-32-zeichen!!'
})

beforeEach(() => {
  raw = schemaDb()
  raw.exec(`
    INSERT INTO mandanten (id, name) VALUES ('team-b', 'Berg'), ('team-c', 'Camping');
    UPDATE mandanten SET status = 'gesperrt' WHERE id = 'team-c';
    INSERT INTO users (id, email, password_hash, role) VALUES ('u1', 'u1@example.test', 'x', 'standard');
    INSERT INTO mandant_mitglieder (user_id, mandant_id, rolle, erstellt_am) VALUES
      ('u1', '${A}', 'owner', '2026-01-01'), ('u1', 'team-b', 'member', '2026-06-01'),
      ('u1', 'team-c', 'admin', '2026-07-01');
  `)
  state.db = asD1(raw)
})

async function wechseln(mandantId: string, mid: string | null = A) {
  const token = await createToken({ id: 'u1', email: 'u1@example.test', mandantId: mid }, 0)
  return POST(
    new NextRequest('https://x.test/api/auth/team-wechseln', {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: `${COOKIE_NAME}=${token}` },
      body: JSON.stringify({ mandantId }),
    })
  )
}

describe('Teamwechsel', () => {
  it('stellt ein JWT mit dem neuen Team aus und merkt es als zuletzt genutzt', async () => {
    const res = await wechseln('team-b')
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ success: true, data: { mandant: { id: 'team-b', name: 'Berg' }, rolle: 'member' } })
    const neu = res.cookies.get(COOKIE_NAME)?.value
    expect((await verifyToken(neu!))?.mid).toBe('team-b')
    expect(raw.prepare("SELECT letzter_mandant_id AS l FROM users WHERE id = 'u1'").get()).toEqual({ l: 'team-b' })
  })

  it('fremdes Team → 404, gesperrtes Team → 403, ohne Anmeldung → 401', async () => {
    raw.exec("INSERT INTO mandanten (id, name) VALUES ('team-x', 'Fremd')")
    expect((await wechseln('team-x')).status).toBe(404)
    expect((await wechseln('unbekannt')).status).toBe(404)
    const gesperrt = await wechseln('team-c')
    expect(gesperrt.status).toBe(403)
    expect(((await gesperrt.json()) as { code: string }).code).toBe('tenant_locked')
    expect(raw.prepare("SELECT letzter_mandant_id AS l FROM users WHERE id = 'u1'").get()).toEqual({ l: null })
    const ohne = await POST(
      new NextRequest('https://x.test/api/auth/team-wechseln', { method: 'POST', body: JSON.stringify({ mandantId: A }) })
    )
    expect(ohne.status).toBe(401)
  })

  it('Wechsel aus einem gesperrten Team heraus ist möglich', async () => {
    expect((await wechseln(A, 'team-c')).status).toBe(200)
  })

  it('widerrufenes Token (Token-Version) → 401', async () => {
    raw.exec("UPDATE users SET token_version = 1 WHERE id = 'u1'")
    expect((await wechseln('team-b')).status).toBe(401)
  })
})

describe('Auswahl des aktiven Teams', () => {
  it('ohne Team im Token: zuletzt genutztes, sonst älteste aktive Mitgliedschaft', async () => {
    const db = asD1(raw)
    expect((await getBenutzerMitMitgliedschaft(db, 'u1', null))?.mitgliedschaft?.mandantId).toBe(A)
    raw.exec("UPDATE users SET letzter_mandant_id = 'team-b' WHERE id = 'u1'")
    expect((await getBenutzerMitMitgliedschaft(db, 'u1', null))?.mitgliedschaft?.mandantId).toBe('team-b')
    // Team im Token hat Vorrang
    expect((await getBenutzerMitMitgliedschaft(db, 'u1', A))?.mitgliedschaft?.mandantId).toBe(A)
    // zuletzt genutztes Team inzwischen gesperrt: älteste aktive Mitgliedschaft
    raw.exec("UPDATE users SET letzter_mandant_id = 'team-c' WHERE id = 'u1'")
    expect((await getBenutzerMitMitgliedschaft(db, 'u1', null))?.mitgliedschaft?.mandantId).toBe(A)
    // gesperrte Teams nur, wenn ausdrücklich gewählt
    raw.exec(`UPDATE users SET letzter_mandant_id = NULL; DELETE FROM mandant_mitglieder WHERE mandant_id = '${A}'`)
    raw.exec("UPDATE mandant_mitglieder SET erstellt_am = '2025-01-01' WHERE mandant_id = 'team-c'")
    expect((await getBenutzerMitMitgliedschaft(db, 'u1', null))?.mitgliedschaft?.mandantId).toBe('team-b')
  })

  it('listet alle eigenen Teams nach Name, ohne fremde', async () => {
    raw.exec("INSERT INTO mandanten (id, name) VALUES ('team-x', 'Fremd')")
    const teams = await listEigeneMitgliedschaften(asD1(raw), 'u1')
    expect(teams.map((t) => [t.mandantId, t.rolle, t.status])).toEqual([
      ['team-b', 'member', 'aktiv'],
      ['team-c', 'admin', 'gesperrt'],
      [A, 'owner', 'aktiv'],
    ])
  })
})
