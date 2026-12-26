import type { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { BESTAND_MANDANT_ID as A } from '@/lib/mandanten/bestand'
import { asD1, schemaDb } from './helpers/sqlite-d1'

/** Passwort per Link zurücksetzen (#535): Anforderung, Einlösen, Betreiber, Versand */
const state = vi.hoisted(() => ({ db: null as unknown, jobs: [] as Promise<unknown>[], logs: [] as unknown[] }))
vi.mock('@/lib/db/client', () => ({ getDB: vi.fn(async () => state.db) }))
vi.mock('@/lib/logger', () => {
  const log = (...args: unknown[]) => void state.logs.push(args)
  return { logger: { error: log, warn: log, info: log } }
})
vi.mock('@/lib/wait-until', () => ({
  runInBackground: vi.fn(async (job: Promise<unknown>) => void state.jobs.push(job)),
}))

import { POST as anfordern } from '@/app/api/auth/passwort-link/anfordern/route'
import { POST as einloesen } from '@/app/api/auth/passwort-link/einloesen/route'
import { POST as pruefen } from '@/app/api/auth/passwort-link/pruefen/route'
import { POST as betreiberLink } from '@/app/api/betrieb/mandanten/[id]/mitglieder/[userId]/passwort-link/route'
import { COOKIE_NAME, createToken, verifyPassword } from '@/lib/auth'
import { konfigurierteAppUrl, mailMitLinkMoeglich } from '@/lib/mail/app-url'
import { parseMailFrom } from '@/lib/mail/http-transport'
import { getMailTransport } from '@/lib/mail/mail-transport'
import { MAX_JE_EMAIL, MAX_JE_IP } from '@/lib/passwort-link-rate-limit'

let raw: DatabaseSync
const mailFetch = vi.fn<typeof fetch>()
const NEU = 'neues-passwort-123'

beforeAll(() => {
  process.env.JWT_SECRET = 'test-geheimnis-mit-mindestens-32-zeichen!!'
})

beforeEach(() => {
  raw = schemaDb()
  raw.exec(`
    INSERT INTO mandanten (id, name) VALUES ('team-b', 'Berg');
    INSERT INTO users (id, email, password_hash, role, ist_betreiber, must_change_password) VALUES
      ('u-betreiber', 'betrieb@example.test', 'x', 'standard', 1, 0),
      ('u-inhaber', 'inhaber@example.test', 'x', 'standard', 0, 0),
      ('u-mitglied', 'mitglied@example.test', 'x', 'standard', 0, 1);
    INSERT INTO mandant_mitglieder (user_id, mandant_id, rolle) VALUES
      ('u-inhaber', '${A}', 'owner'), ('u-mitglied', '${A}', 'member');
  `)
  state.db = asD1(raw)
  state.jobs = []
  state.logs = []
  mailFetch.mockReset()
  mailFetch.mockImplementation(async () => Response.json({ messageId: 'm1' }, { status: 201 }))
  vi.stubGlobal('fetch', mailFetch)
  vi.stubEnv('MAIL_TRANSPORT', 'http')
  vi.stubEnv('MAIL_HTTP_API_KEY', 'geheimer-schluessel')
  vi.stubEnv('MAIL_FROM', 'CampCheck <noreply@example.test>')
  vi.stubEnv('NEXT_PUBLIC_APP_URL', 'https://app.example.test/')
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

const post = (body: unknown, headers: Record<string, string> = {}) =>
  new NextRequest('https://boese.test/api', {
    method: 'POST',
    headers: { 'content-type': 'application/json', host: 'boese.test', 'x-forwarded-host': 'boese.test', ...headers },
    body: JSON.stringify(body),
  })

async function fordereAn(email: string, ip?: string) {
  const res = await anfordern(post({ email }, ip ? { 'cf-connecting-ip': ip } : {}))
  await Promise.all(state.jobs)
  return res
}

const mail = (i = 0) =>
  JSON.parse(String(mailFetch.mock.calls[i]![1]!.body)) as { to: Array<{ email: string }>; textContent: string; subject: string }
const tokenAusMail = (i = 0) => /\/passwort-zuruecksetzen#([0-9a-f]{64})/.exec(mail(i).textContent)![1]!
const gueltig = async (token: string) =>
  ((await (await pruefen(post({ token }))).json()) as { data: { gueltig: boolean } }).data.gueltig
const user = (id: string) => raw.prepare('SELECT * FROM users WHERE id = ?').get(id) as Record<string, unknown>

describe('Link anfordern', () => {
  it('verschickt einen Link auf die konfigurierte Adresse, nicht auf den Host der Anfrage', async () => {
    const res = await fordereAn(' Mitglied@Example.test ')
    expect(res.status).toBe(200)
    expect(mailFetch).toHaveBeenCalledTimes(1)
    expect(mail().to).toEqual([{ email: 'mitglied@example.test' }])
    expect(mail().subject).toBe('CampCheck: Passwort zurücksetzen')
    expect(mail().textContent).toContain('https://app.example.test/passwort-zuruecksetzen#')
    expect(mail().textContent).not.toContain('boese.test')
    // Nur der Hash liegt in der DB
    expect(user('u-mitglied').password_reset_token).not.toBe(tokenAusMail())
    expect(await gueltig(tokenAusMail())).toBe(true)
  })

  it('antwortet bei unbekannter Adresse gleich und verschickt nichts', async () => {
    const bekannt = await fordereAn('mitglied@example.test')
    const unbekannt = await fordereAn('niemand@example.test')
    expect(unbekannt.status).toBe(bekannt.status)
    expect(await unbekannt.text()).toBe(await bekannt.text())
    expect(mailFetch).toHaveBeenCalledTimes(1)
  })

  it('bremst je Adresse – auch bei unbekannten', async () => {
    for (const email of ['mitglied@example.test', 'niemand@example.test']) {
      for (let i = 0; i < MAX_JE_EMAIL; i++) expect((await fordereAn(email)).status).toBe(200)
      const res = await fordereAn(email)
      expect(res.status).toBe(429)
      expect(Number(res.headers.get('Retry-After'))).toBeGreaterThan(0)
    }
    expect(mailFetch).toHaveBeenCalledTimes(MAX_JE_EMAIL)
    raw.exec('UPDATE login_attempts SET window_start = window_start - 3601')
    expect((await fordereAn('mitglied@example.test')).status).toBe(200)
  })

  it('bremst je IP', async () => {
    for (let i = 0; i < MAX_JE_IP; i++) expect((await fordereAn(`p${i}@example.test`, '192.0.2.1')).status).toBe(200)
    expect((await fordereAn('mitglied@example.test', '192.0.2.1')).status).toBe(429)
    expect((await fordereAn('mitglied@example.test', '192.0.2.2')).status).toBe(200)
  })

  it('ohne eingerichteten Versand 503', async () => {
    vi.stubEnv('MAIL_TRANSPORT', 'none')
    expect((await fordereAn('mitglied@example.test')).status).toBe(503)
    expect(user('u-mitglied').password_reset_token).toBeNull()
  })

  it('loggt bei Versandfehlern weder Adresse noch Link', async () => {
    mailFetch.mockImplementation(async () => Response.json({ code: 'unauthorized', message: 'mitglied@example.test' }, { status: 401 }))
    expect((await fordereAn('mitglied@example.test')).status).toBe(200)
    const logs = JSON.stringify(state.logs)
    expect(logs).toContain('401 (unauthorized)')
    expect(logs).not.toContain('mitglied@example.test')
    expect(logs).not.toContain(tokenAusMail())
    expect(logs).not.toContain('geheimer-schluessel')
  })
})

describe('Link einlösen', () => {
  it('setzt das Passwort, beendet Sitzungen, hebt die Anmeldesperre auf – und gilt nur einmal', async () => {
    raw.exec("INSERT INTO login_attempts (key, fail_count, window_start, locked_until) VALUES ('email:mitglied@example.test', 5, 1, 9999999999)")
    await fordereAn('mitglied@example.test')
    const token = tokenAusMail()
    expect((await einloesen(post({ token, password: NEU }))).status).toBe(200)
    const u = user('u-mitglied')
    expect(await verifyPassword(NEU, String(u.password_hash))).toBe(true)
    expect(u).toMatchObject({ token_version: 1, must_change_password: 0, password_reset_token: null })
    expect(raw.prepare("SELECT COUNT(*) AS n FROM login_attempts WHERE key LIKE 'email:%'").get()).toEqual({ n: 0 })

    expect(await gueltig(token)).toBe(false)
    expect((await einloesen(post({ token, password: 'noch-ein-passwort' }))).status).toBe(404)
    expect(user('u-mitglied').token_version).toBe(1)
  })

  it('lehnt abgelaufene und unbekannte Links ab', async () => {
    await fordereAn('mitglied@example.test')
    const token = tokenAusMail()
    raw.exec("UPDATE users SET password_reset_expires = datetime('now', '-1 second') WHERE id = 'u-mitglied'")
    for (const t of [token, 'f'.repeat(64)]) {
      expect(await gueltig(t)).toBe(false)
      expect((await einloesen(post({ token: t, password: NEU }))).status).toBe(404)
    }
    expect(user('u-mitglied').password_hash).toBe('x')
  })

  it('ein neuer Link macht den alten ungültig', async () => {
    await fordereAn('mitglied@example.test')
    await fordereAn('mitglied@example.test')
    expect(await gueltig(tokenAusMail(0))).toBe(false)
    expect(await gueltig(tokenAusMail(1))).toBe(true)
  })

  it('zu kurzes Passwort: 400, der Link bleibt gültig', async () => {
    await fordereAn('mitglied@example.test')
    expect((await einloesen(post({ token: tokenAusMail(), password: 'kurz' }))).status).toBe(400)
    expect(await gueltig(tokenAusMail())).toBe(true)
  })
})

describe('Betreiber', () => {
  const ausloesen = async (als: string, team: string, userId: string) =>
    betreiberLink(
      post({}, { cookie: `${COOKIE_NAME}=${await createToken({ id: als, email: `${als}@example.test`, mandantId: A }, 0)}` }),
      { params: Promise.resolve({ id: team, userId }) }
    )
  const protokoll = () =>
    raw.prepare("SELECT details FROM betrieb_protokoll WHERE aktion = 'passwort_link_erstellt'").all() as Array<{ details: string }>

  it('nur der Betreiber, nur Mitglieder des Teams', async () => {
    expect((await ausloesen('u-inhaber', A, 'u-mitglied')).status).toBe(403)
    expect((await ausloesen('u-betreiber', 'team-b', 'u-mitglied')).status).toBe(404)
    expect(user('u-mitglied').password_reset_token).toBeNull()
    expect(protokoll()).toEqual([])
  })

  it('mit Versand per E-Mail, ohne den Link in der Antwort', async () => {
    const res = await ausloesen('u-betreiber', A, 'u-mitglied')
    expect(await res.json()).toEqual({ success: true, data: { perEmail: true } })
    expect(await gueltig(tokenAusMail())).toBe(true)
    expect(JSON.parse(protokoll()[0]!.details)).toEqual({ user_id: 'u-mitglied', email: 'mitglied@example.test', weg: 'email' })
  })

  it('ohne Versand oder bei Versandfehler als Link, der nicht im Protokoll steht', async () => {
    vi.stubEnv('MAIL_TRANSPORT', '')
    const linkAus = async () =>
      ((await (await ausloesen('u-betreiber', A, 'u-mitglied')).json()) as { data: { pfad: string } }).data.pfad.split('#')[1]!
    const token = await linkAus()
    expect(await gueltig(token)).toBe(true)
    expect(protokoll()).toHaveLength(1)

    vi.stubEnv('MAIL_TRANSPORT', 'http')
    mailFetch.mockRejectedValue(new TypeError('offline'))
    const token2 = await linkAus()
    expect(await gueltig(token2)).toBe(true)
    expect(protokoll().map((p) => (JSON.parse(p.details) as { weg: string }).weg)).toEqual(['link', 'email', 'link'])
    expect(JSON.stringify(protokoll())).not.toContain(token)
    expect(JSON.stringify(protokoll())).not.toContain(token2)
  })
})

describe('Versand einrichten', () => {
  it('unvollständige oder unbekannte Einstellungen lassen den Versand aus', () => {
    const env = { MAIL_TRANSPORT: 'http', MAIL_HTTP_API_KEY: 'k', MAIL_FROM: 'a@example.test' }
    expect(getMailTransport(env)).toMatchObject({ name: 'http', aktiv: true })
    expect(getMailTransport({ ...env, MAIL_HTTP_API_KEY: ' ' }).aktiv).toBe(false)
    expect(getMailTransport({ ...env, MAIL_FROM: 'kein-absender' }).aktiv).toBe(false)
    expect(getMailTransport({ ...env, MAIL_HTTP_PROVIDER: 'andere' }).aktiv).toBe(false)
    expect(getMailTransport({ ...env, MAIL_TRANSPORT: 'htpp' }).aktiv).toBe(false)
    // Ohne eigene Adresse keine Mails mit Links
    expect(mailMitLinkMoeglich(env)).toBe(false)
    expect(mailMitLinkMoeglich({ ...env, NEXT_PUBLIC_APP_URL: 'https://app.example.test' })).toBe(true)
  })

  it('Absender und App-Adresse', () => {
    expect(parseMailFrom('"Camp Check" <a@example.test>')).toEqual({ email: 'a@example.test', name: 'Camp Check' })
    expect(parseMailFrom('a@example.test')).toEqual({ email: 'a@example.test' })
    expect(konfigurierteAppUrl({ NEXT_PUBLIC_APP_URL: 'https://app.example.test/pfad/' })).toBe('https://app.example.test')
    expect(konfigurierteAppUrl({ NEXT_PUBLIC_APP_URL: 'http://app.example.test' })).toBeNull()
    expect(konfigurierteAppUrl({ NEXT_PUBLIC_APP_URL: 'http://localhost:3000' })).toBe('http://localhost:3000')
    expect(konfigurierteAppUrl({ NEXT_PUBLIC_APP_URL: 'app.example.test' })).toBeNull()
  })
})
