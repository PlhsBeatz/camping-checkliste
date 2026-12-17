import type { DatabaseSync } from 'node:sqlite'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'
import { BESTAND_MANDANT_ID as A } from '@/lib/mandanten/bestand'
import { asD1, schemaDb } from './helpers/sqlite-d1'

/** Client erwartet ein Team, der Server löst ein anderes auf → 409 `team_gewechselt` (#405) */
const state = vi.hoisted(() => ({ db: null as unknown }))
vi.mock('@/lib/db/client', () => ({ getDB: vi.fn(async () => state.db) }))
vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }))

import { COOKIE_NAME, createToken } from '@/lib/auth'
import { requireAuth } from '@/lib/api-auth'
import { withAuth } from '@/lib/api-handler'
import { TEAM_HEADER } from '@/lib/team-header'
import type { UserContext } from '@/lib/permissions'

let raw: DatabaseSync

beforeAll(() => {
  process.env.JWT_SECRET = 'test-geheimnis-mit-mindestens-32-zeichen!!'
})

beforeEach(() => {
  raw = schemaDb()
  raw.exec(`
    INSERT INTO mandanten (id, name) VALUES ('team-b', 'Berg');
    INSERT INTO users (id, email, password_hash, role) VALUES ('u1', 'u1@example.test', 'x', 'standard');
    INSERT INTO mandant_mitglieder (user_id, mandant_id, rolle, erstellt_am) VALUES
      ('u1', '${A}', 'owner', '2026-01-01'), ('u1', 'team-b', 'member', '2026-06-01');
  `)
  state.db = asD1(raw)
})

async function anfrage(opts: { mid?: string | null; team?: string; url?: string; method?: string } = {}) {
  const token = await createToken({ id: 'u1', email: 'u1@example.test', mandantId: opts.mid ?? A }, 0)
  const headers: Record<string, string> = { cookie: `${COOKIE_NAME}=${token}` }
  if (opts.team !== undefined) headers[TEAM_HEADER] = opts.team
  return new NextRequest(opts.url ?? 'https://x.test/api/test', { method: opts.method ?? 'GET', headers })
}

async function code(res: Response): Promise<string> {
  return ((await res.json()) as { code: string }).code
}

describe('requireAuth mit erwartetem Team', () => {
  it('ohne Header (ältere Clients, Integrationen) wie bisher: Team aus dem JWT', async () => {
    const auth = await requireAuth(await anfrage())
    expect(auth).not.toBeInstanceOf(NextResponse)
    expect((auth as { userContext: UserContext }).userContext.mandantId).toBe(A)
  })

  it('passender Header → normaler Zugriff', async () => {
    const auth = await requireAuth(await anfrage({ mid: 'team-b', team: 'team-b' }))
    expect((auth as { userContext: UserContext }).userContext.mandantId).toBe('team-b')
  })

  it('leerer Header zählt wie kein Header', async () => {
    const auth = await requireAuth(await anfrage({ team: '  ' }))
    expect(auth).not.toBeInstanceOf(NextResponse)
  })

  it('anderes Team im Header (Teamwechsel in einem anderen Tab) → 409 team_gewechselt', async () => {
    const res = await requireAuth(await anfrage({ mid: 'team-b', team: A }))
    expect(res).toBeInstanceOf(NextResponse)
    expect((res as NextResponse).status).toBe(409)
    expect(await code(res as NextResponse)).toBe('team_gewechselt')
  })

  it('aus dem Team entfernt: kein stiller Rückfall auf ein anderes Team, wenn der Client sein Team mitschickt', async () => {
    raw.exec(`DELETE FROM mandant_mitglieder WHERE user_id = 'u1' AND mandant_id = '${A}'`)
    const res = (await requireAuth(await anfrage({ mid: A, team: A }))) as NextResponse
    expect(res.status).toBe(409)
    expect(await code(res)).toBe('team_gewechselt')
  })

  it('aus dem Team entfernt, Alt-Client ohne Header: Rückfall auf das verbleibende Team wie bisher', async () => {
    raw.exec(`DELETE FROM mandant_mitglieder WHERE user_id = 'u1' AND mandant_id = '${A}'`)
    const auth = await requireAuth(await anfrage({ mid: A }))
    expect((auth as { userContext: UserContext }).userContext.mandantId).toBe('team-b')
  })

  it('widerrufene Sitzung bleibt 401 – vor der Team-Prüfung', async () => {
    raw.exec("UPDATE users SET token_version = 1 WHERE id = 'u1'")
    const res = (await requireAuth(await anfrage({ team: 'team-b' }))) as NextResponse
    expect(res.status).toBe(401)
  })
})

describe('withAuth-Route', () => {
  const handler = vi.fn(async () => NextResponse.json({ success: true }))
  const POST = withAuth(handler, { route: 'POST /api/test' })

  beforeEach(() => handler.mockClear())

  it('schreibt bei Abweichung nichts – der Handler läuft gar nicht erst', async () => {
    const res = await POST(await anfrage({ mid: 'team-b', team: A, method: 'POST' }), { params: Promise.resolve({}) })
    expect(res.status).toBe(409)
    expect(await code(res)).toBe('team_gewechselt')
    expect(handler).not.toHaveBeenCalled()
  })

  it('ohne Header läuft der Handler normal', async () => {
    const res = await POST(await anfrage({ method: 'POST' }), { params: Promise.resolve({}) })
    expect(res.status).toBe(200)
    expect(handler).toHaveBeenCalledOnce()
  })
})
