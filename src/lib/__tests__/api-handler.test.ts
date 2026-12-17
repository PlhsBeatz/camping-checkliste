import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'

const mocks = vi.hoisted(() => ({
  requireAuth: vi.fn(),
  getDB: vi.fn(async () => ({ fake: 'db' })),
  logError: vi.fn(),
}))

vi.mock('@/lib/api-auth', async () => {
  const { NextResponse: R } = await import('next/server')
  return {
    requireAuth: mocks.requireAuth,
    requireAdmin: (ctx: { role: string }) =>
      ctx.role === 'admin' || ctx.role === 'owner'
        ? null
        : R.json({ error: 'Keine Berechtigung' }, { status: 403 }),
  }
})
vi.mock('@/lib/db/client', () => ({ getDB: mocks.getDB }))
vi.mock('@/lib/logger', () => ({ logger: { error: mocks.logError } }))

import { ApiError, legacyNull, parseJsonBody, parseQuery, serverError, withAuth, zEmail } from '@/lib/api-handler'

function authAs(role: string) {
  mocks.requireAuth.mockResolvedValue({
    session: { id: 'u1' },
    userContext: { userId: 'u1', role, mitreisenderId: null },
  })
}

function req(body?: unknown, url = 'https://x.test/api/demo') {
  return new NextRequest(url, {
    method: body === undefined ? 'GET' : 'POST',
    body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
  })
}

const ctx = { params: Promise.resolve({}) }

beforeEach(() => {
  vi.clearAllMocks()
  authAs('admin')
})

describe('withAuth', () => {
  const schema = z.object({ titel: z.string().min(1).max(5) })

  it('reicht validierten Body, DB und userContext an den Handler', async () => {
    const handler = vi.fn(async ({ body, db, userContext }) =>
      NextResponse.json({ titel: body.titel, db, role: userContext.role })
    )
    const route = withAuth(handler, { route: 'POST /api/demo', schema })
    const res = await route(req({ titel: 'Zelt', extra: 'weg' }), ctx)
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ titel: 'Zelt', db: { fake: 'db' }, role: 'admin' })
    // Unbekannte Felder werden verworfen
    expect(handler.mock.calls[0]?.[0].body).toEqual({ titel: 'Zelt' })
  })

  it('gibt 401 von requireAuth unverändert weiter', async () => {
    mocks.requireAuth.mockResolvedValue(NextResponse.json({ error: 'Nicht angemeldet' }, { status: 401 }))
    const handler = vi.fn()
    const res = await withAuth(handler, { route: 'GET /api/demo' })(req(), ctx)
    expect(res.status).toBe(401)
    expect(handler).not.toHaveBeenCalled()
  })

  it('prüft die Mindestrolle', async () => {
    authAs('member')
    const handler = vi.fn()
    expect((await withAuth(handler, { route: 'x', role: 'admin' })(req(), ctx)).status).toBe(403)
    expect(handler).not.toHaveBeenCalled()
  })

  it('prüft das feinere Recht (permission) vor dem Body', async () => {
    const handler = vi.fn(async () => NextResponse.json({ ok: true }))
    const verboten = vi.fn(() => NextResponse.json({ error: 'Keine Berechtigung (Wartung)' }, { status: 403 }))
    // Auch bei ungültigem Body zuerst 403 – kein Hinweis auf das Schema für Unberechtigte
    const res = await withAuth(handler, { route: 'x', schema, permission: verboten })(req('{kaputt'), ctx)
    expect(res.status).toBe(403)
    expect(verboten).toHaveBeenCalledWith(expect.objectContaining({ userId: 'u1' }))
    expect(handler).not.toHaveBeenCalled()

    const erlaubt = await withAuth(handler, { route: 'x', permission: () => null })(req(), ctx)
    expect(erlaubt.status).toBe(200)
  })

  it('400 bei kaputtem JSON und bei Schemafehlern – mit Feldhinweis', async () => {
    const route = withAuth(vi.fn(), { route: 'x', schema })
    const kaputt = await route(req('{nicht json'), ctx)
    expect(kaputt.status).toBe(400)
    const zuLang = await route(req({ titel: 'viel zu lang' }), ctx)
    expect(zuLang.status).toBe(400)
    const json = (await zuLang.json()) as { code: string; error: string; fields: { path: string }[] }
    expect(json.code).toBe('validation')
    expect(json.error).toContain('titel')
    expect(json.fields).toEqual([expect.objectContaining({ path: 'titel' })])
    expect(((await kaputt.json()) as { code: string }).code).toBe('validation')
  })

  it('validiert Query-Parameter', async () => {
    const route = withAuth(async ({ query }) => NextResponse.json(query), {
      route: 'x',
      query: z.object({ id: z.string().min(1) }),
    })
    expect((await route(req(undefined, 'https://x.test/api/demo'), ctx)).status).toBe(400)
    const ok = await route(req(undefined, 'https://x.test/api/demo?id=abc'), ctx)
    expect(await ok.json()).toEqual({ id: 'abc' })
  })

  it('ApiError ergibt die gewünschte Antwort', async () => {
    const res = await withAuth(
      async () => {
        throw new ApiError(404, 'not_found', 'Urlaub nicht gefunden')
      },
      { route: 'x' }
    )(req(), ctx)
    expect(res.status).toBe(404)
    expect(await res.json()).toEqual({ success: false, code: 'not_found', error: 'Urlaub nicht gefunden' })
  })

  it('ApiError ohne Meldung nutzt den Standardtext des Codes', async () => {
    const res = await withAuth(
      async () => {
        throw new ApiError(409, 'conflict')
      },
      { route: 'x' }
    )(req(), ctx)
    expect(await res.json()).toEqual({
      success: false,
      code: 'conflict',
      error: 'Konflikt mit dem aktuellen Stand',
    })
  })

  it('Alt-Fehlerantworten und 401/403 bekommen den Code aus dem Status', async () => {
    const alt = await withAuth(
      async () => NextResponse.json({ error: 'Kein Platz' }, { status: 404, headers: { 'x-test': '1' } }),
      { route: 'x' }
    )(req(), ctx)
    expect(alt.status).toBe(404)
    expect(alt.headers.get('x-test')).toBe('1')
    expect(await alt.json()).toEqual({ success: false, code: 'not_found', error: 'Kein Platz' })

    mocks.requireAuth.mockResolvedValue(NextResponse.json({ error: 'Nicht angemeldet' }, { status: 401 }))
    const anon = await withAuth(vi.fn(), { route: 'x' })(req(), ctx)
    expect(((await anon.json()) as { code: string }).code).toBe('unauthorized')

    authAs('member')
    const verboten = await withAuth(vi.fn(), { route: 'x', role: 'admin' })(req(), ctx)
    expect(((await verboten.json()) as { code: string }).code).toBe('forbidden')
  })

  it('lässt Erfolgsantworten und eigene Codes unverändert', async () => {
    const ok = await withAuth(async () => NextResponse.json({ success: true, data: 1 }), { route: 'x' })(req(), ctx)
    expect(await ok.json()).toEqual({ success: true, data: 1 })
    const eigen = await withAuth(
      async () => NextResponse.json({ success: false, code: 'quota_exceeded', error: 'Limit' }, { status: 503 }),
      { route: 'x' }
    )(req(), ctx)
    expect(((await eigen.json()) as { code: string }).code).toBe('quota_exceeded')
  })

  it('unerwartete Fehler: generische 500, Details nur im Log', async () => {
    const res = await withAuth(
      async () => {
        throw new Error('D1_ERROR: no such column: geheim')
      },
      { route: 'POST /api/demo' }
    )(req(), ctx)
    expect(res.status).toBe(500)
    const text = await res.text()
    expect(text).not.toContain('geheim')
    expect(JSON.parse(text)).toMatchObject({ code: 'internal' })
    expect(mocks.logError).toHaveBeenCalledWith('API-Fehler', expect.any(Error), { route: 'POST /api/demo' })
  })

  it('löst Route-Params auf', async () => {
    const route = withAuth<{ id: string }>(async ({ params }) => NextResponse.json(params), { route: 'x' })
    const res = await route(req(), { params: Promise.resolve({ id: '42' }) })
    expect(await res.json()).toEqual({ id: '42' })
  })
})

describe('Helfer', () => {
  it('serverError verrät keine Details', async () => {
    const res = serverError(new Error('SQLITE_CONSTRAINT: users.email'), 'POST /api/x')
    expect(res.status).toBe(500)
    expect(await res.text()).not.toContain('SQLITE')
  })

  it('parseQuery: Zahlen per coerce, ungültige Werte per catch auf Standard', () => {
    const schema = z.object({ limit: z.coerce.number().int().min(1).max(100).catch(50).default(50) })
    expect(parseQuery(req(undefined, 'https://x.test/a?limit=20'), schema)).toEqual({ data: { limit: 20 } })
    expect(parseQuery(req(undefined, 'https://x.test/a?limit=abc'), schema)).toEqual({ data: { limit: 50 } })
    expect(parseQuery(req(undefined, 'https://x.test/a?limit=5000'), schema)).toEqual({ data: { limit: 50 } })
    const strict = parseQuery(req(undefined, 'https://x.test/a'), z.object({ id: z.string().min(1) }))
    expect((strict as NextResponse).status).toBe(400)
  })

  it('legacyNull: null bleibt zur Laufzeit erhalten (Altverhalten), Typprüfung greift weiter', () => {
    const schema = z.object({ details: z.string().max(5).nullish().transform(legacyNull) })
    expect(schema.parse({ details: null })).toEqual({ details: null })
    expect(schema.parse({})).toEqual({})
    expect(schema.safeParse({ details: 'zu lang!' }).success).toBe(false)
    expect(schema.safeParse({ details: 42 }).success).toBe(false)
  })

  it('parseJsonBody liefert Daten oder 400', async () => {
    const schema = z.object({ email: zEmail })
    const ok = await parseJsonBody(req({ email: '  Anna@Example.ORG ' }), schema)
    expect(ok).toEqual({ data: { email: 'anna@example.org' } })
    const bad = await parseJsonBody(req({ email: 'keine-mail' }), schema)
    expect(bad).toBeInstanceOf(NextResponse)
    expect((bad as NextResponse).status).toBe(400)
  })
})

describe('withAuth und Gäste (#406)', () => {
  it('Gast: 403 ohne gast-Freigabe, Handler läuft mit gast: true', async () => {
    authAs('guest')
    const handler = vi.fn(async () => NextResponse.json({ success: true }))
    const gesperrt = withAuth(handler, { route: 'GET /api/demo' })
    expect((await gesperrt(req(), ctx)).status).toBe(403)
    expect(handler).not.toHaveBeenCalled()
    const frei = withAuth(handler, { route: 'GET /api/demo', gast: true })
    expect((await frei(req(), ctx)).status).toBe(200)
    // Admin-Routen bleiben für Gäste gesperrt, auch mit gast: true
    const admin = withAuth(handler, { route: 'GET /api/demo', gast: true, role: 'admin' })
    expect((await admin(req(), ctx)).status).toBe(403)
  })
})
