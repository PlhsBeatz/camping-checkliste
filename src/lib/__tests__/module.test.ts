import type { DatabaseSync } from 'node:sqlite'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { BESTAND_MANDANT_ID as A } from '@/lib/mandanten/bestand'
import { asD1, schemaDb } from './helpers/sqlite-d1'

/** Module je Team und Kontingente (#255) */
const state = vi.hoisted(() => ({ db: null as unknown }))
vi.mock('@/lib/db/client', () => ({ getDB: vi.fn(async () => state.db), getCampingPhotosR2: vi.fn(async () => null) }))
vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }))
vi.mock('next-intl/server', () => ({ getTranslations: vi.fn(async () => (key: string) => key) }))

import { COOKIE_NAME, createToken } from '@/lib/auth'
import { ApiError } from '@/lib/api-handler'
import { ladeModulStand, pruefeFremdApiZugang, setzeModulAktiv } from '@/lib/db/module'
import { apiNutzungMonat, recordApiNutzung } from '@/lib/db/api-nutzung'
import { MODULE } from '@/lib/module'
import { GET as checklisten } from '@/app/api/checklisten/route'
import { GET as moduleLesen, PUT as moduleSchalten } from '@/app/api/module/route'
import { PUT as betriebModule } from '@/app/api/betrieb/mandanten/[id]/module/route'
import { GET as me } from '@/app/api/auth/me/route'
import { GET as buchungsimporte } from '@/app/api/booking-import/route'

let raw: DatabaseSync
const B = 'team-b'
const ENV_MIT_SCHLUESSEL = { OPENROUTER_API_KEY: 'k', GOOGLE_MAPS_API_KEY: 'g' }

beforeAll(() => {
  process.env.JWT_SECRET = 'test-geheimnis-mit-mindestens-32-zeichen!!'
})

beforeEach(() => {
  delete process.env.OPENROUTER_API_KEY
  delete process.env.GOOGLE_MAPS_API_KEY
  raw = schemaDb()
  raw.exec(`
    INSERT INTO mandanten (id, name) VALUES ('${B}', 'Berg');
    INSERT INTO users (id, email, password_hash, role) VALUES ('u-a', 'a@example.test', 'x', 'standard');
    INSERT INTO users (id, email, password_hash, role) VALUES ('u-b', 'b@example.test', 'x', 'standard');
    INSERT INTO users (id, email, password_hash, role) VALUES ('u-m', 'm@example.test', 'x', 'standard');
    INSERT INTO users (id, email, password_hash, role, ist_betreiber) VALUES ('u-op', 'op@example.test', 'x', 'standard', 1);
    INSERT INTO mandant_mitglieder (user_id, mandant_id, rolle) VALUES ('u-a', '${A}', 'owner');
    INSERT INTO mandant_mitglieder (user_id, mandant_id, rolle) VALUES ('u-b', '${B}', 'owner');
    INSERT INTO mandant_mitglieder (user_id, mandant_id, rolle) VALUES ('u-m', '${B}', 'member');
  `)
  state.db = asD1(raw)
})

async function anfrage(url: string, userId: string, mandantId: string | null, method = 'GET', body?: unknown) {
  const token = await createToken({ id: userId, email: `${userId}@example.test`, mandantId }, 0)
  return new NextRequest(`https://app.test${url}`, {
    method,
    headers: { cookie: `${COOKIE_NAME}=${token}`, 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
}
const ohne = { params: Promise.resolve({} as Record<string, never>) }

describe('Standard und Stand', () => {
  it('Bestandsteam behält alle Module, neues Team startet ohne', async () => {
    const a = await ladeModulStand(asD1(raw), A, ENV_MIT_SCHLUESSEL)
    expect(a.every((m) => m.aktiv && m.wirksam)).toBe(true)
    const b = await ladeModulStand(asD1(raw), B, ENV_MIT_SCHLUESSEL)
    expect(b.map((m) => m.modul)).toEqual([...MODULE])
    expect(b.some((m) => m.aktiv)).toBe(false)
  })

  it('ohne Plattform-Schlüssel sind Fremd-API-Module nicht wirksam', async () => {
    const a = await ladeModulStand(asD1(raw), A, {})
    expect(a.find((m) => m.modul === 'ki_recherche')).toMatchObject({ aktiv: true, verfuegbar: false, wirksam: false })
    expect(a.find((m) => m.modul === 'checklisten')).toMatchObject({ wirksam: true })
  })

  it('gesperrtes Modul lässt sich nicht einschalten', async () => {
    raw.exec(`INSERT INTO mandant_module (mandant_id, modul, gesperrt) VALUES ('${B}', 'wartung', 1)`)
    expect(await setzeModulAktiv(asD1(raw), B, 'wartung', true)).toBe(false)
    expect(await setzeModulAktiv(asD1(raw), B, 'checklisten', true)).toBe(true)
  })
})

describe('Durchsetzung', () => {
  it('withAuth({ modul }) antwortet mit module_disabled, bis das Modul an ist', async () => {
    const aus = await checklisten(await anfrage('/api/checklisten', 'u-b', B), ohne)
    expect(aus.status).toBe(403)
    expect(((await aus.json()) as { code: string }).code).toBe('module_disabled')
    raw.exec(`INSERT INTO mandant_module (mandant_id, modul, aktiv) VALUES ('${B}', 'checklisten', 1)`)
    expect((await checklisten(await anfrage('/api/checklisten', 'u-b', B), ohne)).status).toBe(200)
    // Team A unberührt
    expect((await checklisten(await anfrage('/api/checklisten', 'u-a', A), ohne)).status).toBe(200)
  })

  it('Fremd-API: Modul aus → 403, Kontingent erschöpft → 429', async () => {
    const db = asD1(raw)
    const fehler = async (fn: () => Promise<void>) => {
      try {
        await fn()
        return null
      } catch (e) {
        return e instanceof ApiError ? `${e.status} ${e.code}` : String(e)
      }
    }
    expect(await fehler(() => pruefeFremdApiZugang(db, B, 'ki_recherche', ENV_MIT_SCHLUESSEL))).toBe('403 module_disabled')
    expect(await fehler(() => pruefeFremdApiZugang(db, A, 'ki_recherche', {}))).toBe('403 module_disabled')
    expect(await fehler(() => pruefeFremdApiZugang(db, A, 'ki_recherche', ENV_MIT_SCHLUESSEL))).toBeNull()

    raw.exec(`INSERT INTO api_kontingente (mandant_id, modul, monat_limit_aufrufe) VALUES ('${A}', 'ki_recherche', 2)`)
    await recordApiNutzung(db, { anbieter: 'openrouter', modul: 'platzplan', mandantId: A })
    expect(await fehler(() => pruefeFremdApiZugang(db, A, 'ki_recherche', ENV_MIT_SCHLUESSEL))).toBeNull()
    await recordApiNutzung(db, { anbieter: 'openrouter', modul: 'kategorievorschlag', mandantId: A })
    expect(await fehler(() => pruefeFremdApiZugang(db, A, 'ki_recherche', ENV_MIT_SCHLUESSEL))).toBe('429 quota_exceeded')
    // Nutzung eines anderen Monats zählt nicht
    expect(await fehler(() => pruefeFremdApiZugang(db, A, 'ki_recherche', ENV_MIT_SCHLUESSEL, '2000-01'))).toBeNull()
    // Anderes Modul (Google) hat eigenes Kontingent
    expect(await fehler(() => pruefeFremdApiZugang(db, A, 'google_dienste', ENV_MIT_SCHLUESSEL))).toBeNull()
    expect(apiNutzungMonat()).toMatch(/^\d{4}-\d{2}$/)
  })
})

describe('Routen ohne Plattform-Schlüssel', () => {
  it('Buchungsimporte lassen sich ohne OpenRouter-Schlüssel auflisten, solange das Modul an ist', async () => {
    const res = await buchungsimporte(await anfrage('/api/booking-import?count=1', 'u-a', A), ohne)
    expect(res.status).toBe(200)
  })
})

describe('Inhaber und Betreiber', () => {
  it('Inhaber schaltet Module, Mitglied darf nicht', async () => {
    const res = await moduleSchalten(await anfrage('/api/module', 'u-b', B, 'PUT', { modul: 'wartung', aktiv: true }), ohne)
    expect(res.status).toBe(200)
    // Antwort trägt den neuen Stand (fetchApiData erwartet `data`)
    const antwort = (await res.json()) as { success: boolean; data: Array<{ modul: string; aktiv: boolean }> }
    expect(antwort.data.find((m) => m.modul === 'wartung')?.aktiv).toBe(true)
    const stand = (await (await moduleLesen(await anfrage('/api/module', 'u-b', B), ohne)).json()) as {
      data: Array<{ modul: string; aktiv: boolean }>
    }
    expect(stand.data.find((m) => m.modul === 'wartung')?.aktiv).toBe(true)
    expect(
      (await moduleSchalten(await anfrage('/api/module', 'u-m', B, 'PUT', { modul: 'wartung', aktiv: false }), ohne)).status
    ).toBe(403)
  })

  it('Betreiber sperrt und setzt Kontingente, protokolliert; Inhaber kann Gesperrtes nicht einschalten', async () => {
    const ctx = { params: Promise.resolve({ id: B }) }
    const res = await betriebModule(
      await anfrage(`/api/betrieb/mandanten/${B}/module`, 'u-op', null, 'PUT', {
        module: [
          { modul: 'wartung', gesperrt: true },
          { modul: 'ki_recherche', gesperrt: false, kontingent: { aufrufe: 50, kostenMikroUsd: 2_000_000 } },
        ],
      }),
      ctx
    )
    expect(res.status).toBe(200)
    expect(raw.prepare(`SELECT gesperrt FROM mandant_module WHERE mandant_id = ? AND modul = 'wartung'`).get(B)).toEqual({ gesperrt: 1 })
    expect(
      raw.prepare(`SELECT monat_limit_aufrufe, monat_limit_kosten_mikro_usd FROM api_kontingente WHERE mandant_id = ?`).get(B)
    ).toEqual({ monat_limit_aufrufe: 50, monat_limit_kosten_mikro_usd: 2_000_000 })
    expect(raw.prepare(`SELECT COUNT(*) AS n FROM betrieb_protokoll WHERE aktion = 'module_geaendert'`).get()).toEqual({ n: 1 })
    expect(
      (await moduleSchalten(await anfrage('/api/module', 'u-b', B, 'PUT', { modul: 'wartung', aktiv: true }), ohne)).status
    ).toBe(409)
    // Nicht-Betreiber
    expect(
      (await betriebModule(await anfrage(`/api/betrieb/mandanten/${B}/module`, 'u-b', B, 'PUT', { module: [{ modul: 'wartung', gesperrt: false }] }), ctx)).status
    ).toBe(403)
  })

  it('/api/auth/me nennt nur wirksame Module', async () => {
    const lese = async () =>
      ((await (await me(await anfrage('/api/auth/me', 'u-a', A))).json()) as { user: { module: string[] } }).user.module
    const ohneSchluessel = await lese()
    expect(ohneSchluessel).toContain('checklisten')
    expect(ohneSchluessel).not.toContain('ki_recherche')
    process.env.OPENROUTER_API_KEY = 'k'
    expect(await lese()).toContain('ki_recherche')
  })
})
