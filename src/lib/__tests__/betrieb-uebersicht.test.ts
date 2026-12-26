import type { DatabaseSync } from 'node:sqlite'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'
import { BESTAND_MANDANT_ID as A } from '@/lib/mandanten/bestand'
import { asD1, schemaDb } from './helpers/sqlite-d1'

/** Betriebsbereich Teil 3 (#410): Aktivität, Speicher, Plattform-Status, Anmeldung ohne Team */
const state = vi.hoisted(() => ({ db: null as unknown }))
vi.mock('@/lib/db/client', () => ({ getDB: vi.fn(async () => state.db), getCampingPhotosR2: vi.fn(async () => null) }))
vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }))

import { COOKIE_NAME, createToken, hashPassword } from '@/lib/auth'
import { requireAuth } from '@/lib/api-auth'
import { ermittleSpeicher } from '@/lib/betrieb/speicher'
import { plattformStatus } from '@/lib/betrieb/plattform'
import { GET as plattform } from '@/app/api/betrieb/plattform/route'
import { POST as login } from '@/app/api/auth/login/route'

let raw: DatabaseSync

beforeAll(() => {
  process.env.JWT_SECRET = 'test-geheimnis-mit-mindestens-32-zeichen!!'
})

beforeEach(() => {
  raw = schemaDb()
  raw.exec(`
    INSERT INTO users (id, email, password_hash, role) VALUES ('u-a', 'a@example.test', 'x', 'standard');
    INSERT INTO mandant_mitglieder (user_id, mandant_id, rolle) VALUES ('u-a', '${A}', 'owner');
    INSERT INTO users (id, email, password_hash, role, ist_betreiber) VALUES ('u-betreiber', 'betrieb@example.test', 'x', 'standard', 1);
  `)
  state.db = asD1(raw)
})

async function anfrage(url: string, userId: string, mandantId: string | null = A) {
  const token = await createToken({ id: userId, email: `${userId}@example.test`, mandantId }, 0)
  return new NextRequest(`https://app.test${url}`, { headers: { cookie: `${COOKIE_NAME}=${token}` } })
}
const zeile = (sql: string, ...p: unknown[]) => raw.prepare(sql).get(...(p as never[])) as Record<string, unknown> | undefined

describe('letzte Aktivität', () => {
  it('merkt den Tag beim ersten Aufruf und schreibt danach nicht erneut', async () => {
    const heute = new Date().toISOString().slice(0, 10)
    expect(await requireAuth(await anfrage('/api/x', 'u-a'))).not.toBeInstanceOf(NextResponse)
    expect(zeile('SELECT zuletzt_aktiv FROM mandanten WHERE id = ?', A)).toEqual({ zuletzt_aktiv: heute })
    const aenderungen = (raw.prepare('SELECT total_changes() AS n').get() as { n: number }).n
    await requireAuth(await anfrage('/api/x', 'u-a'))
    expect((raw.prepare('SELECT total_changes() AS n').get() as { n: number }).n).toBe(aenderungen)
  })
})

describe('Speicher', () => {
  it('summiert die Dateien unter dem Team-Präfix und nennt Altschlüssel', async () => {
    raw.exec(`
      INSERT INTO campingplaetze (id, name, land, ort, platz_typ, mandant_id) VALUES ('p', 'Platz', 'DE', 'Ort', 'Urlaubsplatz', '${A}');
      INSERT INTO campingplatz_fotos (id, campingplatz_id, source, r2_object_key, mandant_id) VALUES ('f', 'p', 'upload', 'cp/p/f.webp', '${A}');
    `)
    const bucket = {
      list: vi.fn(async ({ prefix }: { prefix: string }) => ({
        objects: [
          { key: `${prefix}cp/p/a.webp`, size: 1500 },
          { key: `${prefix}booking-eml/b.eml`, size: 500 },
        ],
        truncated: false,
      })),
    }
    const r = await ermittleSpeicher(asD1(raw), bucket as never, A)
    expect(bucket.list).toHaveBeenCalledWith(expect.objectContaining({ prefix: `m/${A}/` }))
    expect(r?.altschluessel).toBe(1)
    expect(r?.mandant).toMatchObject({ speicher_bytes: 2000, speicher_dateien: 2 })
    expect(r?.mandant.speicher_stand).toBeTruthy()
    expect(await ermittleSpeicher(asD1(raw), bucket as never, 'nix')).toBeNull()
  })
})

describe('Plattform-Status', () => {
  it('nennt nur, ob etwas gesetzt ist – keine Werte', () => {
    const status = plattformStatus({ OPENROUTER_API_KEY: 'sk-geheim', GITHUB_TOKEN: '  ', BUCHUNGSMAIL_ADRESSE: 'buchung@example.test' })
    expect(JSON.stringify(status)).not.toContain('sk-geheim')
    expect(status.schluessel.find((s) => s.name === 'OPENROUTER_API_KEY')?.gesetzt).toBe(true)
    expect(status.schluessel.find((s) => s.name === 'GITHUB_TOKEN')?.gesetzt).toBe(false)
    expect(status.mail).toEqual({ transport: 'none', aktiv: false, appUrl: false })
    expect(status.buchungsmailAdresse).toBe('buchung@example.test')
  })

  it('Route nur für den Betreiber', async () => {
    expect((await plattform(await anfrage('/api/betrieb/plattform', 'u-a'), { params: Promise.resolve({}) })).status).toBe(403)
    expect((await plattform(await anfrage('/api/betrieb/plattform', 'u-betreiber', null), { params: Promise.resolve({}) })).status).toBe(200)
  })
})

describe('Anmeldung ohne Team', () => {
  async function anmelden(email: string) {
    return login(
      new NextRequest('https://app.test/api/auth/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'cf-connecting-ip': '203.0.113.9' },
        body: JSON.stringify({ email, password: 'ein-langes-passwort' }),
      })
    )
  }

  beforeEach(async () => {
    const hash = await hashPassword('ein-langes-passwort')
    raw.prepare('UPDATE users SET password_hash = ?').run(hash)
    raw.exec(`INSERT INTO users (id, email, password_hash, role) VALUES ('u-los', 'los@example.test', '${hash}', 'standard')`)
  })

  it('Betreiber ohne Team wird angemeldet und in den Betriebsbereich geschickt', async () => {
    const res = await anmelden('betrieb@example.test')
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ success: true, ziel: '/betrieb' })
    expect(res.headers.get('set-cookie')).toContain(COOKIE_NAME)
  })

  it('wer weder Team noch Betreiber ist, bleibt draußen', async () => {
    const res = await anmelden('los@example.test')
    expect(res.status).toBe(403)
    expect(((await res.json()) as { code: string }).code).toBe('no_membership')
  })
})
