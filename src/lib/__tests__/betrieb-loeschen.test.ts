import type { DatabaseSync } from 'node:sqlite'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { BESTAND_MANDANT_ID as A } from '@/lib/mandanten/bestand'
import { asD1, schemaDb } from './helpers/sqlite-d1'

/** Betriebsbereich Teil 2 (#410): Lizenz, Inhaber einladen, Löschen mit Frist */
const state = vi.hoisted(() => ({ db: null as unknown }))
vi.mock('@/lib/db/client', () => ({ getDB: vi.fn(async () => state.db) }))
vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }))
vi.mock('next-intl/server', () => ({
  getTranslations: vi.fn(async () => (key: string) => (key === 'standardHaushalt' ? 'Standard-Haushalt' : key)),
}))

import { COOKIE_NAME, createToken } from '@/lib/auth'
import { POST as teamAnlegen } from '@/app/api/betrieb/mandanten/route'
import { PUT as lizenzSetzen } from '@/app/api/betrieb/mandanten/[id]/lizenz/route'
import { POST as inhaberEinladen } from '@/app/api/betrieb/mandanten/[id]/inhaber/route'
import { POST as loeschungAnfordern, DELETE as loeschungZuruecknehmen } from '@/app/api/betrieb/mandanten/[id]/loeschung/route'
import { POST as einladungAnnehmen } from '@/app/api/auth/accept-invite/route'
import { loescheFaelligeMandanten, NICHT_GELOESCHT, TEAM_LOESCHREIHENFOLGE } from '@/lib/betrieb/loeschen'

let raw: DatabaseSync
const B = 'team-b'

beforeAll(() => {
  process.env.JWT_SECRET = 'test-geheimnis-mit-mindestens-32-zeichen!!'
})

beforeEach(() => {
  raw = schemaDb()
  raw.exec(`
    INSERT INTO users (id, email, password_hash, role, ist_betreiber) VALUES ('u-betreiber', 'betrieb@example.test', 'x', 'standard', 1);
    INSERT INTO mandanten (id, name) VALUES ('${B}', 'Berg');
    INSERT INTO mitreisenden_gruppe (id, name, ist_standard_familie, urlaub_standard_mitnehmen, mandant_id) VALUES ('g-b', 'Familie', 1, 1, '${B}');
  `)
  state.db = asD1(raw)
})

async function anfrage(url: string, method = 'GET', body?: unknown, userId = 'u-betreiber') {
  const token = await createToken({ id: userId, email: `${userId}@example.test`, mandantId: A }, 0)
  return new NextRequest(`https://app.test${url}`, {
    method,
    headers: { cookie: `${COOKIE_NAME}=${token}`, 'content-type': 'application/json', host: 'app.test' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
}
const ctx = (id: string) => ({ params: Promise.resolve({ id }) })
const zeile = (sql: string, ...p: unknown[]) => raw.prepare(sql).get(...(p as never[])) as Record<string, unknown> | undefined

describe('Lizenz', () => {
  it('setzt und entfernt Lizenz und Ablauf, protokolliert', async () => {
    const res = await lizenzSetzen(
      await anfrage(`/api/betrieb/mandanten/${B}/lizenz`, 'PUT', { lizenz: ' Test ', lizenz_bis: '2027-06-30' }),
      ctx(B)
    )
    expect(res.status).toBe(200)
    expect(zeile('SELECT lizenz, lizenz_bis FROM mandanten WHERE id = ?', B)).toEqual({ lizenz: 'Test', lizenz_bis: '2027-06-30' })
    await lizenzSetzen(await anfrage(`/api/betrieb/mandanten/${B}/lizenz`, 'PUT', { lizenz: '', lizenz_bis: null }), ctx(B))
    expect(zeile('SELECT lizenz, lizenz_bis FROM mandanten WHERE id = ?', B)).toEqual({ lizenz: null, lizenz_bis: null })
    expect((zeile("SELECT COUNT(*) AS n FROM betrieb_protokoll WHERE aktion = 'lizenz_gesetzt'") as { n: number }).n).toBe(2)
    const falsch = await lizenzSetzen(
      await anfrage(`/api/betrieb/mandanten/${B}/lizenz`, 'PUT', { lizenz: 'x', lizenz_bis: '30.06.2027' }),
      ctx(B)
    )
    expect(falsch.status).toBe(400)
  })
})

describe('Inhaber einladen', () => {
  it('legt die Person an; wer annimmt, wird Inhaber', async () => {
    const res = await inhaberEinladen(await anfrage(`/api/betrieb/mandanten/${B}/inhaber`, 'POST', { name: 'Bea' }), ctx(B))
    expect(res.status).toBe(200)
    const { data } = (await res.json()) as { data: { link: string } }
    const token = data.link.split('/einladung/')[1]!
    expect(zeile('SELECT gruppe_id FROM mitreisende WHERE name = ? AND mandant_id = ?', 'Bea', B)).toEqual({ gruppe_id: 'g-b' })

    const annehmen = await einladungAnnehmen(
      new NextRequest('https://app.test/api/auth/accept-invite', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ token, email: 'bea@example.test', password: 'ein-langes-passwort' }),
      })
    )
    expect(annehmen.status).toBe(200)
    expect(
      zeile(
        'SELECT mm.rolle FROM mandant_mitglieder mm JOIN users u ON u.id = mm.user_id WHERE u.email = ? AND mm.mandant_id = ?',
        'bea@example.test',
        B
      )
    ).toEqual({ rolle: 'owner' })
  })

  it('gesperrtes oder unbekanntes Team → 404', async () => {
    raw.exec(`UPDATE mandanten SET status = 'gesperrt' WHERE id = '${B}'`)
    expect((await inhaberEinladen(await anfrage(`/api/betrieb/mandanten/${B}/inhaber`, 'POST', { name: 'X' }), ctx(B))).status).toBe(404)
    expect(
      (await inhaberEinladen(await anfrage('/api/betrieb/mandanten/nix/inhaber', 'POST', { name: 'X' }), ctx('nix'))).status
    ).toBe(404)
  })
})

describe('Löschen', () => {
  it('vormerken sperrt sofort mit Frist; zurücknehmen lässt das Team gesperrt', async () => {
    const res = await loeschungAnfordern(await anfrage(`/api/betrieb/mandanten/${B}/loeschung`, 'POST'), ctx(B))
    expect(res.status).toBe(200)
    const z = zeile('SELECT status, loeschen_ab FROM mandanten WHERE id = ?', B) as { status: string; loeschen_ab: string }
    expect(z.status).toBe('loeschung_angefordert')
    expect(z.loeschen_ab).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    await loeschungZuruecknehmen(await anfrage(`/api/betrieb/mandanten/${B}/loeschung`, 'DELETE'), ctx(B))
    expect(zeile('SELECT status, loeschen_ab FROM mandanten WHERE id = ?', B)).toEqual({ status: 'gesperrt', loeschen_ab: null })
  })

  it('die Löschliste erfasst jede Tabelle mit mandant_id', () => {
    const mitTeam = (
      raw
        .prepare(
          `SELECT m.name FROM sqlite_master m WHERE m.type = 'table'
           AND EXISTS (SELECT 1 FROM pragma_table_info(m.name) p WHERE p.name = 'mandant_id')`
        )
        .all() as Array<{ name: string }>
    ).map((r) => r.name)
    const fehlend = mitTeam.filter((t) => !TEAM_LOESCHREIHENFOLGE.includes(t) && !NICHT_GELOESCHT.has(t))
    expect(fehlend).toEqual([])
  })

  it('löscht nach Ablauf der Frist Daten und Dateien nur dieses Teams; Konten und Protokoll bleiben', async () => {
    // Team B mit etwas Inhalt, einem Mitglied, einer Datei (Alt- und neuer Schlüssel)
    const anlegen = await teamAnlegen(await anfrage('/api/betrieb/mandanten', 'POST', { name: 'Nachbar' }), {
      params: Promise.resolve({} as Record<string, never>),
    })
    const nachbar = ((await anlegen.json()) as { data: { id: string } }).data.id
    raw.exec(`
      INSERT INTO users (id, email, password_hash, role, letzter_mandant_id) VALUES ('u-b', 'b@example.test', 'x', 'standard', '${B}');
      INSERT INTO mitreisende (id, name, gruppe_id, mandant_id) VALUES ('m-b', 'Bert', 'g-b', '${B}');
      INSERT INTO mandant_mitglieder (user_id, mandant_id, rolle, mitreisender_id) VALUES ('u-b', '${B}', 'owner', 'm-b');
      INSERT INTO campingplaetze (id, name, land, ort, platz_typ, mandant_id) VALUES ('p-b', 'Platz', 'DE', 'Ort', 'Urlaubsplatz', '${B}');
      INSERT INTO campingplatz_fotos (id, campingplatz_id, source, r2_object_key, mandant_id) VALUES
        ('f1', 'p-b', 'upload', 'cp/p-b/f1.webp', '${B}'), ('f2', 'p-b', 'upload', 'm/${B}/cp/p-b/f2.webp', '${B}'),
        -- präparierte Verweise (Sicherheitsreview #417): dürfen keine Plattformdateien löschen
        ('f3', 'p-b', 'upload', 'backups/d1/camping-backup-2027-01-01T02-30-00Z.json', '${B}'),
        ('f4', 'p-b', 'upload', 'wwk/k1/grundriss-1.webp', '${B}');
      UPDATE mandanten SET status = 'loeschung_angefordert', loeschen_ab = '2027-01-01' WHERE id = '${B}';
    `)
    const geloeschteKeys: string[] = []
    const bucket = {
      list: vi.fn(async () => ({ objects: [{ key: `m/${B}/cp/p-b/f2.webp` }, { key: `m/${B}/booking-eml/x.eml` }], truncated: false })),
      delete: vi.fn(async (keys: string[]) => {
        geloeschteKeys.push(...keys)
      }),
    }
    // Frist noch nicht abgelaufen
    expect(await loescheFaelligeMandanten(asD1(raw), bucket as never, '2026-12-31')).toEqual([])
    expect(await loescheFaelligeMandanten(asD1(raw), bucket as never, '2027-01-01')).toEqual([B])

    expect(zeile('SELECT id FROM mandanten WHERE id = ?', B)).toBeUndefined()
    for (const t of ['mitreisende', 'mitreisenden_gruppe', 'mandant_mitglieder', 'campingplaetze', 'campingplatz_fotos']) {
      expect((zeile(`SELECT COUNT(*) AS n FROM ${t} WHERE mandant_id = ?`, B) as { n: number }).n).toBe(0)
    }
    expect(geloeschteKeys.sort()).toEqual(['cp/p-b/f1.webp', `m/${B}/booking-eml/x.eml`, `m/${B}/cp/p-b/f2.webp`].sort())
    expect(zeile('SELECT letzter_mandant_id FROM users WHERE id = ?', 'u-b')).toEqual({ letzter_mandant_id: null })
    expect(zeile("SELECT user_id, mandant_id FROM betrieb_protokoll WHERE aktion = 'mandant_geloescht'")).toEqual({
      user_id: null,
      mandant_id: B,
    })
    // Anderes Team unberührt
    expect(zeile('SELECT id FROM mandanten WHERE id = ?', nachbar)).toEqual({ id: nachbar })
    expect((zeile('SELECT COUNT(*) AS n FROM mitreisenden_gruppe WHERE mandant_id = ?', nachbar) as { n: number }).n).toBe(1)
  })
})
