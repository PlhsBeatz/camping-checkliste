import type { DatabaseSync } from 'node:sqlite'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { BESTAND_MANDANT_ID as A } from '@/lib/mandanten/bestand'
import { asD1, schemaDb } from './helpers/sqlite-d1'

/** Betriebsbereich (#410): nur Betreiber, Teams anlegen/ändern, Protokoll */
const state = vi.hoisted(() => ({ db: null as unknown }))
vi.mock('@/lib/db/client', () => ({ getDB: vi.fn(async () => state.db) }))
vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }))
vi.mock('next-intl/server', () => ({
  getTranslations: vi.fn(async () => (key: string) => (key === 'standardHaushalt' ? 'Standard-Haushalt' : key)),
}))

import { COOKIE_NAME, createToken } from '@/lib/auth'
import { GET as teamsLesen, POST as teamAnlegen } from '@/app/api/betrieb/mandanten/route'
import { GET as teamLesen, PATCH as teamAendern } from '@/app/api/betrieb/mandanten/[id]/route'
import { POST as teamsSuchen } from '@/app/api/betrieb/mandanten/suche/route'
import { GET as protokollLesen } from '@/app/api/betrieb/protokoll/route'

let raw: DatabaseSync

beforeAll(() => {
  process.env.JWT_SECRET = 'test-geheimnis-mit-mindestens-32-zeichen!!'
})

beforeEach(() => {
  raw = schemaDb()
  raw.exec(`
    INSERT INTO users (id, email, password_hash, role, ist_betreiber) VALUES
      ('u-betreiber', 'betrieb@example.test', 'x', 'standard', 1),
      ('u-inhaber', 'inhaber@example.test', 'x', 'standard', 0);
    INSERT INTO mandant_mitglieder (user_id, mandant_id, rolle) VALUES ('u-inhaber', '${A}', 'owner');
  `)
  state.db = asD1(raw)
})

async function anfrage(userId: string, url: string, init?: { method?: string; body?: unknown }) {
  const token = await createToken({ id: userId, email: `${userId}@example.test`, mandantId: A }, 0)
  return new NextRequest(`https://app.test${url}`, {
    method: init?.method ?? 'GET',
    headers: { cookie: `${COOKIE_NAME}=${token}`, 'content-type': 'application/json' },
    body: init?.body ? JSON.stringify(init.body) : undefined,
  })
}

const ctx = <P extends Record<string, string>>(params: P) => ({ params: Promise.resolve(params) })
const leer = { params: Promise.resolve({} as Record<string, never>) }

describe('Zugriff', () => {
  it('nur Betreiber – auch der Inhaber eines Teams bekommt 403, ohne Anmeldung 401', async () => {
    expect((await teamsLesen(await anfrage('u-inhaber', '/api/betrieb/mandanten'), leer)).status).toBe(403)
    expect((await protokollLesen(await anfrage('u-inhaber', '/api/betrieb/protokoll'), leer)).status).toBe(403)
    const ohne = new NextRequest('https://app.test/api/betrieb/mandanten')
    expect((await teamsLesen(ohne, leer)).status).toBe(401)
    expect((await teamsLesen(await anfrage('u-betreiber', '/api/betrieb/mandanten'), leer)).status).toBe(200)
  })

  it('Betreiber ohne eigene Mitgliedschaft kommt trotzdem hinein', async () => {
    const res = await teamsLesen(await anfrage('u-betreiber', '/api/betrieb/mandanten'), leer)
    const json = (await res.json()) as { data: Array<{ id: string; mitglieder: number }> }
    expect(json.data.find((m) => m.id === A)?.mitglieder).toBe(1)
  })
})

describe('Suche und Detail (#502)', () => {
  type Treffer = { id: string; treffer?: Array<{ email: string; rolle: string }> }

  beforeEach(() => {
    raw.exec(`
      UPDATE mandanten SET name = 'Familie Muster' WHERE id = '${A}';
      INSERT INTO mandanten (id, name) VALUES ('m-b', 'Übersee 100%'), ('m-c', 'Leeres Team');
      INSERT INTO users (id, email, password_hash, role) VALUES
        ('u-gast', 'gast_1@beispiel.test', 'x', 'standard'),
        ('u-gast2', 'gastx1@beispiel.test', 'x', 'standard');
      INSERT INTO mandant_mitglieder (user_id, mandant_id, rolle) VALUES
        ('u-gast', '${A}', 'guest'), ('u-gast2', '${A}', 'member'), ('u-gast', 'm-b', 'owner');
    `)
  })

  const suchen = async (suche: string, userId = 'u-betreiber') =>
    teamsSuchen(await anfrage(userId, '/api/betrieb/mandanten/suche', { method: 'POST', body: { suche } }), leer)
  const treffer = async (suche: string) => ((await (await suchen(suche)).json()) as { data: Treffer[] }).data

  it('findet nach Teamname, auch mit Umlaut und anderer Schreibweise – ohne Adressen zu nennen', async () => {
    expect(await treffer('  übersee ')).toEqual([expect.objectContaining({ id: 'm-b' })])
    expect((await treffer('MUSTER'))[0]).not.toHaveProperty('treffer')
  })

  it('findet nach E-Mail des Inhabers und jedes anderen Mitglieds', async () => {
    expect((await treffer('Inhaber@example')).map((m) => m.id)).toEqual([A])
    const gast = await treffer('gast_1@')
    expect(gast.map((m) => m.id).sort()).toEqual([A, 'm-b'].sort())
    expect(gast.find((m) => m.id === A)?.treffer).toEqual([
      { id: 'u-gast', email: 'gast_1@beispiel.test', rolle: 'guest' },
    ])
  })

  it('nennt ein Team mit mehreren passenden Mitgliedern nur einmal', async () => {
    const r = (await treffer('beispiel.test')).filter((m) => m.id === A)
    expect(r).toHaveLength(1)
    expect(r[0]?.treffer).toHaveLength(2)
  })

  it('nimmt % und _ wörtlich, verträgt lange Adressen und liefert ohne Treffer nichts', async () => {
    expect((await treffer('%')).map((m) => m.id)).toEqual(['m-b'])
    expect(await treffer('inhaber_example')).toEqual([])
    expect(await treffer(`${'a'.repeat(80)}@example.test`)).toEqual([])
  })

  it('nur für den Betreiber, leere Suche 400', async () => {
    expect((await suchen('gast', 'u-inhaber')).status).toBe(403)
    expect((await suchen('  ')).status).toBe(400)
    const res = await teamLesen(await anfrage('u-inhaber', `/api/betrieb/mandanten/${A}`), ctx({ id: A }))
    expect(res.status).toBe(403)
  })

  it('Detail nennt nur Mitglieder dieses Teams, Inhaber zuerst; unbekanntes Team 404', async () => {
    const lesen = async (id: string) =>
      teamLesen(await anfrage('u-betreiber', `/api/betrieb/mandanten/${id}`), ctx({ id }))
    const { data } = (await (await lesen(A)).json()) as {
      data: { mandant: { name: string; mitglieder: number }; mitglieder: Array<{ id: string; rolle: string }> }
    }
    expect(data.mandant).toMatchObject({ name: 'Familie Muster', mitglieder: 3 })
    expect(data.mitglieder.map((m) => [m.id, m.rolle])).toEqual([
      ['u-inhaber', 'owner'],
      ['u-gast2', 'member'],
      ['u-gast', 'guest'],
    ])
    const leeresTeam = (await (await lesen('m-c')).json()) as { data: { mitglieder: unknown[] } }
    expect(leeresTeam.data.mitglieder).toEqual([])
    expect((await lesen('gibt-es-nicht')).status).toBe(404)
  })
})

describe('Teams verwalten', () => {
  it('legt ein Team mit Standard-Haushalt an und protokolliert', async () => {
    const res = await teamAnlegen(
      await anfrage('u-betreiber', '/api/betrieb/mandanten', { method: 'POST', body: { name: '  Neues Team ' } }),
      leer
    )
    expect(res.status).toBe(201)
    const { data } = (await res.json()) as { data: { id: string; name: string; status: string; zeitzone: string } }
    expect(data).toMatchObject({ name: 'Neues Team', status: 'aktiv', zeitzone: 'Europe/Berlin' })
    expect(data.id).toMatch(/^mandant_[0-9a-f-]{36}$/)
    const haushalt = raw
      .prepare('SELECT name, ist_standard_familie, urlaub_standard_mitnehmen FROM mitreisenden_gruppe WHERE mandant_id = ?')
      .all(data.id)
    expect(haushalt).toEqual([{ name: 'Standard-Haushalt', ist_standard_familie: 1, urlaub_standard_mitnehmen: 1 }])

    const prot = await protokollLesen(await anfrage('u-betreiber', '/api/betrieb/protokoll'), leer)
    const { data: eintraege } = (await prot.json()) as {
      data: Array<{ aktion: string; mandant_id: string; mandant_name: string; user_email: string }>
    }
    expect(eintraege[0]).toMatchObject({
      aktion: 'mandant_angelegt',
      mandant_id: data.id,
      mandant_name: 'Neues Team',
      user_email: 'betrieb@example.test',
    })
  })

  it('lehnt leere Namen ab', async () => {
    const res = await teamAnlegen(
      await anfrage('u-betreiber', '/api/betrieb/mandanten', { method: 'POST', body: { name: '   ' } }),
      leer
    )
    expect(res.status).toBe(400)
  })

  it('umbenennen, sperren, entsperren – jeweils protokolliert; unbekanntes Team 404', async () => {
    const patch = async (body: unknown, id = A) =>
      teamAendern(await anfrage('u-betreiber', `/api/betrieb/mandanten/${id}`, { method: 'PATCH', body }), ctx({ id }))

    expect((await patch({ name: 'Familie Muster' })).status).toBe(200)
    expect((await patch({ status: 'gesperrt' })).status).toBe(200)
    expect(raw.prepare('SELECT name, status FROM mandanten WHERE id = ?').get(A)).toEqual({
      name: 'Familie Muster',
      status: 'gesperrt',
    })
    expect((await patch({ status: 'aktiv' })).status).toBe(200)
    expect((await patch({ name: 'x' }, 'gibt-es-nicht')).status).toBe(404)
    expect((await patch({})).status).toBe(400)

    const aktionen = (
      raw.prepare('SELECT aktion FROM betrieb_protokoll ORDER BY rowid').all() as Array<{ aktion: string }>
    ).map((r) => r.aktion)
    expect(aktionen).toEqual(['mandant_umbenannt', 'mandant_gesperrt', 'mandant_entsperrt'])
    // Unveränderter Name: kein Eintrag
    await patch({ name: 'Familie Muster' })
    expect((raw.prepare('SELECT COUNT(*) AS n FROM betrieb_protokoll').get() as { n: number }).n).toBe(3)
  })

  it('zur Löschung vorgemerktes Team wird nicht still entsperrt', async () => {
    raw.exec(`UPDATE mandanten SET status = 'loeschung_angefordert' WHERE id = '${A}'`)
    const res = await teamAendern(
      await anfrage('u-betreiber', `/api/betrieb/mandanten/${A}`, { method: 'PATCH', body: { status: 'aktiv' } }),
      ctx({ id: A })
    )
    expect(res.status).toBe(200)
    expect((raw.prepare('SELECT status FROM mandanten WHERE id = ?').get(A) as { status: string }).status).toBe(
      'loeschung_angefordert'
    )
  })
})
