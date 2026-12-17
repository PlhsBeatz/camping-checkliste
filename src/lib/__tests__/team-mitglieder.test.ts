import type { DatabaseSync } from 'node:sqlite'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { BESTAND_MANDANT_ID as A } from '@/lib/mandanten/bestand'
import { asD1, schemaDb } from './helpers/sqlite-d1'

/** Einladung für bestehende Konten, Mitglied entfernen, Passwort-Reset bei Konten mehrerer Teams (#405) */
const state = vi.hoisted(() => ({ db: null as unknown }))
vi.mock('@/lib/db/client', () => ({ getDB: vi.fn(async () => state.db) }))
vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }))

import { COOKIE_NAME, createToken, verifyToken } from '@/lib/auth'
import { removeMitglied } from '@/lib/db/mitgliedschaften'
import { GET as einladungLesen, POST as einladungAnnehmen } from '@/app/api/auth/accept-invite/route'
import { DELETE as mitgliedEntfernen } from '@/app/api/users/[id]/route'
import { POST as passwortReset } from '@/app/api/auth/password-reset/route'
import { DELETE as mitreisenderLoeschen } from '@/app/api/mitreisende/route'
import { deleteMitreisender } from '@/lib/db/mitreisende'

let raw: DatabaseSync

beforeAll(() => {
  process.env.JWT_SECRET = 'test-geheimnis-mit-mindestens-32-zeichen!!'
})

beforeEach(() => {
  raw = schemaDb()
  raw.exec(`
    INSERT INTO mandanten (id, name) VALUES ('team-b', 'Berg');
    INSERT INTO mitreisenden_gruppe (id, name, mandant_id) VALUES ('gb', 'Familie', 'team-b');
    INSERT INTO mitreisende (id, name, gruppe_id, mandant_id) VALUES ('mb', 'Gast', 'gb', 'team-b');
    INSERT INTO users (id, email, password_hash, role) VALUES
      ('u-inhaber', 'inhaber@example.test', 'x', 'standard'),
      ('u-admin', 'admin@example.test', 'x', 'standard'),
      ('u-mitglied', 'mitglied@example.test', 'x', 'standard'),
      ('u-b', 'b@example.test', 'x', 'standard');
    INSERT INTO mandant_mitglieder (user_id, mandant_id, rolle) VALUES
      ('u-inhaber', '${A}', 'owner'), ('u-admin', '${A}', 'admin'), ('u-mitglied', '${A}', 'member'),
      ('u-b', 'team-b', 'owner');
    INSERT INTO einladungen (id, token, mandant_id, mitreisender_id, role, erstellt_von)
      VALUES ('e1', 'tok-1', 'team-b', 'mb', 'standard', 'u-b');
  `)
  state.db = asD1(raw)
})

async function cookie(userId: string, mid: string | null = A) {
  return `${COOKIE_NAME}=${await createToken({ id: userId, email: `${userId}@example.test`, mandantId: mid }, 0)}`
}

function req(url: string, method: string, opts: { cookie?: string; body?: unknown } = {}) {
  const headers: Record<string, string> = { 'content-type': 'application/json' }
  if (opts.cookie) headers.cookie = opts.cookie
  return new NextRequest(`https://x.test${url}`, {
    method,
    headers,
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
  })
}

const mitglieder = (mandantId: string) =>
  raw.prepare('SELECT user_id AS u, rolle AS r FROM mandant_mitglieder WHERE mandant_id = ? ORDER BY user_id').all(mandantId)

describe('Einladung mit bestehendem Konto', () => {
  it('GET zeigt Team und angemeldetes Konto', async () => {
    const res = await einladungLesen(req('/api/auth/accept-invite?token=tok-1', 'GET', { cookie: await cookie('u-mitglied') }))
    expect(await res.json()).toMatchObject({ team_name: 'Berg', angemeldet_als: 'mitglied@example.test', bereits_mitglied: false })
    const anonym = await einladungLesen(req('/api/auth/accept-invite?token=tok-1', 'GET'))
    expect(await anonym.json()).toMatchObject({ angemeldet_als: null })
  })

  it('angemeldetes Konto wird Mitglied, aktives Team wechselt', async () => {
    const res = await einladungAnnehmen(
      req('/api/auth/accept-invite', 'POST', { cookie: await cookie('u-mitglied'), body: { token: 'tok-1', bestehendesKonto: true } })
    )
    expect(res.status).toBe(200)
    expect(mitglieder('team-b')).toContainEqual({ u: 'u-mitglied', r: 'member' })
    // Bisherige Mitgliedschaft bleibt
    expect(mitglieder(A)).toContainEqual({ u: 'u-mitglied', r: 'member' })
    expect((await verifyToken(res.cookies.get(COOKIE_NAME)!.value))?.mid).toBe('team-b')
    expect(raw.prepare("SELECT letzter_mandant_id AS l FROM users WHERE id = 'u-mitglied'").get()).toEqual({ l: 'team-b' })
    expect(raw.prepare("SELECT angenommen_am IS NOT NULL AS a FROM einladungen WHERE id = 'e1'").get()).toEqual({ a: 1 })
  })

  it('ohne Anmeldung 401, schon Mitglied 409 (Rolle bleibt)', async () => {
    expect(
      (await einladungAnnehmen(req('/api/auth/accept-invite', 'POST', { body: { token: 'tok-1', bestehendesKonto: true } }))).status
    ).toBe(401)
    const res = await einladungAnnehmen(
      req('/api/auth/accept-invite', 'POST', { cookie: await cookie('u-b', 'team-b'), body: { token: 'tok-1', bestehendesKonto: true } })
    )
    expect(res.status).toBe(409)
    expect(mitglieder('team-b')).toEqual([{ u: 'u-b', r: 'owner' }])
  })

  it('veraltete Session 401, angenommener Token 404, bereits Mitglied im GET', async () => {
    raw.exec("UPDATE users SET token_version = 1 WHERE id = 'u-mitglied'")
    const alt = await einladungAnnehmen(
      req('/api/auth/accept-invite', 'POST', { cookie: await cookie('u-mitglied'), body: { token: 'tok-1', bestehendesKonto: true } })
    )
    expect(alt.status).toBe(401)
    const get = await einladungLesen(req('/api/auth/accept-invite?token=tok-1', 'GET', { cookie: await cookie('u-b', 'team-b') }))
    expect(await get.json()).toMatchObject({ bereits_mitglied: true })
    const ok = await einladungAnnehmen(
      req('/api/auth/accept-invite', 'POST', { cookie: await cookie('u-admin'), body: { token: 'tok-1', bestehendesKonto: true } })
    )
    expect(ok.status).toBe(200)
    const nochmal = await einladungAnnehmen(
      req('/api/auth/accept-invite', 'POST', { cookie: await cookie('u-inhaber'), body: { token: 'tok-1', bestehendesKonto: true } })
    )
    expect(nochmal.status).toBe(404)
  })

  it('Mitreisender inzwischen verknüpft → 409, ohne neues Konto', async () => {
    raw.exec("UPDATE mandant_mitglieder SET mitreisender_id = 'mb' WHERE user_id = 'u-b'")
    const res = await einladungAnnehmen(
      req('/api/auth/accept-invite', 'POST', { body: { token: 'tok-1', email: 'neu@example.test', password: 'neues-passwort-123' } })
    )
    expect(res.status).toBe(409)
    expect(raw.prepare("SELECT COUNT(*) AS n FROM users WHERE email = 'neu@example.test'").get()).toEqual({ n: 0 })
  })

  it('Registrierung mit vergebener E-Mail → 409 mit Hinweis auf Anmeldung', async () => {
    const res = await einladungAnnehmen(
      req('/api/auth/accept-invite', 'POST', { body: { token: 'tok-1', email: 'mitglied@example.test', password: 'neues-passwort-123' } })
    )
    expect(res.status).toBe(409)
    expect(((await res.json()) as { code: string }).code).toBe('conflict')
  })
})

describe('Mitglied entfernen', () => {
  const entfernen = async (wer: string, wen: string) =>
    mitgliedEntfernen(req(`/api/users/${wen}`, 'DELETE', { cookie: await cookie(wer) }), { params: Promise.resolve({ id: wen }) })

  it('Admin entfernt Mitglied; Konto und Mitreisender bleiben', async () => {
    expect((await entfernen('u-admin', 'u-mitglied')).status).toBe(200)
    expect(mitglieder(A).map((m) => (m as { u: string }).u)).not.toContain('u-mitglied')
    expect(raw.prepare("SELECT COUNT(*) AS n FROM users WHERE id = 'u-mitglied'").get()).toEqual({ n: 1 })
  })

  it('Admin darf Inhaber nicht entfernen, sich selbst niemand, fremde Konten 404, Mitglied ohne Recht 403', async () => {
    expect((await entfernen('u-admin', 'u-inhaber')).status).toBe(403)
    expect((await entfernen('u-inhaber', 'u-inhaber')).status).toBe(400)
    expect((await entfernen('u-inhaber', 'u-b')).status).toBe(404)
    expect((await entfernen('u-mitglied', 'u-admin')).status).toBe(403)
    expect(mitglieder(A)).toHaveLength(3)
  })

  it('letzter Inhaber bleibt (Datenschicht)', async () => {
    const db = asD1(raw)
    expect(await removeMitglied(db, 'team-b', 'u-b')).toBe('letzter_inhaber')
    expect(await removeMitglied(db, 'team-b', 'u-mitglied')).toBe('kein_mitglied')
    raw.exec("INSERT INTO mandant_mitglieder (user_id, mandant_id, rolle) VALUES ('u-admin', 'team-b', 'owner')")
    expect(await removeMitglied(db, 'team-b', 'u-b')).toBe('ok')
  })
})

describe('Passwort-Reset', () => {
  it('nicht für Konten, die auch zu einem anderen Team gehören', async () => {
    raw.exec("INSERT INTO mandant_mitglieder (user_id, mandant_id, rolle) VALUES ('u-mitglied', 'team-b', 'owner')")
    const res = await passwortReset(req('/api/auth/password-reset', 'POST', { cookie: await cookie('u-admin'), body: { userId: 'u-mitglied' } }), {
      params: Promise.resolve({}),
    })
    expect(res.status).toBe(409)
    expect(raw.prepare("SELECT password_hash AS p FROM users WHERE id = 'u-mitglied'").get()).toEqual({ p: 'x' })
  })
})

describe('Person mit verknüpftem Konto löschen', () => {
  beforeEach(() => {
    raw.exec(`
      INSERT INTO mitreisenden_gruppe (id, name) VALUES ('ga', 'Familie A');
      INSERT INTO mitreisende (id, name, gruppe_id) VALUES ('ma', 'Mia', 'ga');
      UPDATE mandant_mitglieder SET mitreisender_id = 'ma' WHERE user_id = 'u-mitglied' AND mandant_id = '${A}';
    `)
  })

  const loeschen = async () =>
    mitreisenderLoeschen(req('/api/mitreisende?id=ma', 'DELETE', { cookie: await cookie('u-admin') }), { params: Promise.resolve({}) })

  it('erst Zugang entziehen, dann löschen', async () => {
    expect((await loeschen()).status).toBe(409)
    expect(raw.prepare("SELECT COUNT(*) AS n FROM mitreisende WHERE id = 'ma'").get()).toEqual({ n: 1 })
    // Datenschicht schützt auch ohne Vorprüfung
    expect(await deleteMitreisender(asD1(raw), A, 'ma')).toBe(false)

    const entfernt = await mitgliedEntfernen(req('/api/users/u-mitglied', 'DELETE', { cookie: await cookie('u-admin') }), {
      params: Promise.resolve({ id: 'u-mitglied' }),
    })
    expect(entfernt.status).toBe(200)
    expect((await loeschen()).status).toBe(200)
    expect(raw.prepare("SELECT COUNT(*) AS n FROM mitreisende WHERE id = 'ma'").get()).toEqual({ n: 0 })
  })
})
