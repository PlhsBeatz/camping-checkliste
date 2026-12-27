import type { DatabaseSync } from 'node:sqlite'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { BESTAND_MANDANT_ID as A } from '@/lib/mandanten/bestand'
import { asD1, schemaDb } from './helpers/sqlite-d1'

/** Einrichtungsassistent für neue Teams (docs/konzept-onboarding.md) */
const state = vi.hoisted(() => ({ db: null as unknown }))
vi.mock('@/lib/db/client', () => ({ getDB: vi.fn(async () => state.db), getCampingPhotosR2: vi.fn(async () => null) }))
vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }))
vi.mock('next-intl/server', () => ({ getTranslations: vi.fn(async () => (key: string) => key) }))

import { COOKIE_NAME, createToken } from '@/lib/auth'
import { getEquipmentByTags } from '@/lib/db/tags'
import type { EinrichtungDaten } from '@/lib/einrichtung'
import { defaultTransportIdsForDate } from '@/lib/transport-types'
import { getTransportVehicles } from '@/lib/db/transport'
import { GET, POST } from '@/app/api/onboarding/route'
import { PUT as moduleSchalten } from '@/app/api/module/route'
import { POST as fahrzeugAnlegen, PUT as fahrzeugAendern } from '@/app/api/transport-vehicles/route'

let raw: DatabaseSync
const B = 'team-b'
const ohne = { params: Promise.resolve({} as Record<string, never>) }

beforeAll(() => {
  process.env.JWT_SECRET = 'test-geheimnis-mit-mindestens-32-zeichen!!'
})

beforeEach(() => {
  delete process.env.GOOGLE_MAPS_API_KEY
  raw = schemaDb()
  raw.exec(`
    INSERT INTO mandanten (id, name) VALUES ('${B}', 'Berg');
    INSERT INTO mitreisenden_gruppe (id, name, sort_order, ist_standard_familie, urlaub_standard_mitnehmen, mandant_id)
      VALUES ('g-b', 'Haushalt', 0, 1, 1, '${B}'), ('g-a', 'Haushalt A', 0, 0, 1, '${A}');
    INSERT INTO mitreisende (id, name, gruppe_id, mandant_id) VALUES ('p-jana', 'Jana', 'g-b', '${B}'), ('p-a', 'Fremd', 'g-a', '${A}');
    INSERT INTO transportmittel (id, name, zul_gesamtgewicht, eigengewicht, mandant_id) VALUES ('t-a', 'Auto', 2000, 1500, '${A}');
    INSERT INTO users (id, email, password_hash, role) VALUES ('u-b', 'b@example.test', 'x', 'standard'), ('u-m', 'm@example.test', 'x', 'standard');
    INSERT INTO mandant_mitglieder (user_id, mandant_id, rolle, mitreisender_id) VALUES ('u-b', '${B}', 'owner', 'p-jana');
    INSERT INTO mandant_mitglieder (user_id, mandant_id, rolle) VALUES ('u-m', '${B}', 'member');
  `)
  state.db = asD1(raw)
})

async function anfrage(url: string, method: string, body?: unknown, userId = 'u-b') {
  const token = await createToken({ id: userId, email: `${userId}@example.test`, mandantId: B }, 0)
  return new NextRequest(`https://app.test${url}`, {
    method,
    headers: { cookie: `${COOKIE_NAME}=${token}`, 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
}
type Antwort<T = EinrichtungDaten> = { status: number; data: T; error?: string }
async function sende<T = EinrichtungDaten>(body: unknown, userId?: string): Promise<Antwort<T>> {
  const res = await POST(await anfrage('/api/onboarding', 'POST', body, userId), ohne)
  return { status: res.status, ...((await res.json()) as { data: T; error?: string }) }
}
const lade = async () =>
  ((await (await GET(await anfrage('/api/onboarding', 'GET'), ohne)).json()) as { data: EinrichtungDaten }).data
const zaehle = (sql: string) => (raw.prepare(sql).get() as { n: number }).n

const personen = (mehr: object = {}) => ({
  aktion: 'personen',
  haushaltName: 'Familie Sommer',
  personen: [
    { id: 'p-jana', name: 'Jana', kind: false },
    { id: 'p-mia', name: 'Mia', kind: true },
  ],
  entfernt: [],
  ...mehr,
})
const auto = { rolle: 'auto', name: 'Auto', zulGesamtgewicht: 2100, eigengewicht: 1600 }
const wohnwagen = { rolle: 'wohnwagen', name: 'Wohnwagen', zulGesamtgewicht: 1500, eigengewicht: 1300 }
const wohnmobil = { rolle: 'wohnmobil', name: 'Wohnmobil', zulGesamtgewicht: 3500, eigengewicht: 2900 }

describe('Schritte', () => {
  it('führt vom leeren Team bis zur gefüllten Packlisten-Grundlage und merkt sich den Stand', async () => {
    expect(await lade()).toMatchObject({ reiseart: null, schritt: 0, haushaltName: 'Haushalt', fahrzeuge: {} })

    expect((await sende({ aktion: 'reiseart', reiseart: 'wohnwagen' })).data.schritt).toBe(2)
    const p = await sende(personen())
    expect(p.data).toMatchObject({ schritt: 3, haushaltName: 'Familie Sommer' })
    expect(p.data.personen).toEqual([
      { id: 'p-jana', name: 'Jana', kind: false, verknuepft: true },
      { id: 'p-mia', name: 'Mia', kind: true, verknuepft: false },
    ])

    const f = await sende({ aktion: 'fahrzeuge', fahrzeuge: [auto, wohnwagen], geschaetzt: true })
    expect(f.data).toMatchObject({ schritt: 4, gewichteGeschaetzt: true })
    expect(await lade()).toEqual(f.data)
    // Beide Fahrzeuge sind in neuen Urlauben vorausgewählt
    const db = asD1(raw)
    const fahrzeuge = await getTransportVehicles(db, B)
    expect(defaultTransportIdsForDate(fahrzeuge, '2027-07-01')).toHaveLength(2)

    const transportId = f.data.fahrzeuge.wohnwagen!.id
    const i = await sende<{ angelegt: number }>({
      aktion: 'importieren', reiseart: 'wohnwagen', detailgrad: 'grob', bereiche: ['schlafen', 'kueche'], transportId, immerDabei: true,
    })
    expect(i.data.angelegt).toBeGreaterThan(0)
    // Der Generator findet alles ohne Tags, mit Packort
    const treffer = await getEquipmentByTags(db, B, [])
    expect(treffer).toHaveLength(i.data.angelegt)
    expect(new Set(treffer.map((t) => t.transport_id))).toEqual(new Set([transportId]))
    expect(new Set(treffer.map((t) => t.hauptkategorie_titel))).toEqual(new Set(['Schlafen', 'Küche']))
    expect(raw.prepare(`SELECT onboarding_erledigt_am IS NOT NULL AS n FROM mandanten WHERE id = '${B}'`).get()).toEqual({ n: 1 })

    // Danach sind die Schritte gesperrt
    expect((await sende({ aktion: 'reiseart', reiseart: 'zelt' })).status).toBe(409)
    expect((await sende(personen())).status).toBe(409)
  })

  it('wiederholtes Absenden legt nichts doppelt an', async () => {
    await sende({ aktion: 'reiseart', reiseart: 'wohnwagen' })
    await sende(personen())
    await sende(personen())
    await sende({ aktion: 'fahrzeuge', fahrzeuge: [auto, wohnwagen], geschaetzt: true })
    const f = await sende({ aktion: 'fahrzeuge', fahrzeuge: [{ ...auto, eigengewicht: 1500 }, wohnwagen], geschaetzt: false })
    expect(f.data.gewichteGeschaetzt).toBe(false)
    expect(f.data.fahrzeuge.auto?.eigengewicht).toBe(1500)
    expect(zaehle(`SELECT COUNT(*) AS n FROM mitreisende WHERE mandant_id = '${B}'`)).toBe(2)
    expect(zaehle(`SELECT COUNT(*) AS n FROM transportmittel WHERE mandant_id = '${B}'`)).toBe(2)
  })

  it('andere Reiseart räumt nur selbst angelegte, unbenutzte Fahrzeuge weg', async () => {
    raw.exec(`INSERT INTO transportmittel (id, name, anzeigename, fahrzeugtyp, zul_gesamtgewicht, eigengewicht, mandant_id)
              VALUES ('t-eigen', 't-eigen', 'Kombi', 'auto', 2000, 1500, '${B}')`)
    await sende({ aktion: 'reiseart', reiseart: 'wohnwagen' })
    // Vorhandenes Auto wird übernommen und behält seinen Namen
    const f = await sende({ aktion: 'fahrzeuge', fahrzeuge: [auto, wohnwagen], geschaetzt: false })
    expect(f.data.fahrzeuge.auto).toMatchObject({ id: 't-eigen', name: 'Kombi', zulGesamtgewicht: 2100 })

    await sende({ aktion: 'reiseart', reiseart: 'wohnmobil' })
    await sende({ aktion: 'fahrzeuge', fahrzeuge: [wohnmobil], geschaetzt: false })
    const namen = raw.prepare(`SELECT anzeigename FROM transportmittel WHERE mandant_id = ? ORDER BY anzeigename`).all(B)
    expect(namen.map((n) => (n as { anzeigename: string }).anzeigename)).toEqual(['Kombi', 'Wohnmobil'])
  })

  it('Name schon vergeben: nächster freier Name statt Fehler', async () => {
    raw.exec(`INSERT INTO transportmittel (id, name, anzeigename, fahrzeugtyp, zul_gesamtgewicht, eigengewicht, mandant_id)
              VALUES ('t-box', 't-box', 'Auto', 'dachbox', 70, 20, '${B}')`)
    await sende({ aktion: 'reiseart', reiseart: 'zelt' })
    const f = await sende({ aktion: 'fahrzeuge', fahrzeuge: [auto], geschaetzt: false })
    expect(f.data.fahrzeuge.auto?.name).toBe('Auto 2')
  })

  it('entfernt Personen nur auf Zuruf, nie mit Konto', async () => {
    await sende(personen())
    await sende(personen({ personen: [{ id: 'p-jana', name: 'Jana', kind: false }] }))
    expect(zaehle(`SELECT COUNT(*) AS n FROM mitreisende WHERE mandant_id = '${B}'`)).toBe(2)
    await sende(personen({ personen: [{ id: 'p-jana', name: 'Jana', kind: false }], entfernt: ['p-mia'] }))
    expect(zaehle(`SELECT COUNT(*) AS n FROM mitreisende WHERE mandant_id = '${B}'`)).toBe(1)
    const r = await sende(personen({ personen: [{ id: 'p-neu', name: 'Neu', kind: false }], entfernt: ['p-jana'] }))
    expect(r.status).toBe(409)
    expect(zaehle(`SELECT COUNT(*) AS n FROM mitreisende WHERE id = 'p-jana'`)).toBe(1)
  })

  it('„Nur Kategorien“ legt keine Gegenstände an, „Immer dabei“ ist abschaltbar', async () => {
    const nur = await sende<{ angelegt: number }>({ aktion: 'importieren', reiseart: 'zelt', detailgrad: 'grob', nurKategorien: true })
    expect(nur.data.angelegt).toBe(0)
    expect(zaehle(`SELECT COUNT(*) AS n FROM kategorien WHERE mandant_id = '${B}'`)).toBeGreaterThan(0)
    await sende({ aktion: 'importieren', reiseart: 'zelt', detailgrad: 'grob', immerDabei: false })
    expect(zaehle(`SELECT COUNT(*) AS n FROM ausruestungsgegenstaende WHERE mandant_id = '${B}'`)).toBeGreaterThan(0)
    expect(await getEquipmentByTags(asD1(raw), B, [])).toHaveLength(0)
  })
})

describe('Schutz', () => {
  it('fremde Personen und Fahrzeuge bleiben unberührt', async () => {
    await sende(personen({ entfernt: ['p-a'] }))
    expect(zaehle(`SELECT COUNT(*) AS n FROM mitreisende WHERE id = 'p-a'`)).toBe(1)
    const res = await sende({ aktion: 'importieren', reiseart: 'zelt', detailgrad: 'grob', transportId: 't-a' })
    expect(res.status).toBe(404)
    expect(zaehle(`SELECT COUNT(*) AS n FROM ausruestungsgegenstaende WHERE mandant_id = '${B}'`)).toBe(0)
  })

  it('Mitglieder dürfen nicht, unpassende Eingaben werden abgelehnt', async () => {
    expect((await sende({ aktion: 'reiseart', reiseart: 'zelt' }, 'u-m')).status).toBe(403)
    expect((await GET(await anfrage('/api/onboarding', 'GET', undefined, 'u-m'), ohne)).status).toBe(403)
    expect((await sende({ aktion: 'fahrzeuge', fahrzeuge: [auto], geschaetzt: false })).status).toBe(409)
    await sende({ aktion: 'reiseart', reiseart: 'wohnwagen' })
    expect((await sende({ aktion: 'fahrzeuge', fahrzeuge: [auto], geschaetzt: false })).status).toBe(400)
    expect((await sende({ aktion: 'fahrzeuge', fahrzeuge: [{ ...auto, eigengewicht: 2200 }, wohnwagen], geschaetzt: false })).status).toBe(400)
  })

  it('nicht eingerichtetes Modul lässt sich nicht einschalten', async () => {
    const schalte = async (aktiv: boolean) =>
      (await moduleSchalten(await anfrage('/api/module', 'PUT', { modul: 'google_dienste', aktiv }), ohne)).status
    expect(await schalte(true)).toBe(409)
    expect(await schalte(false)).toBe(200)
    process.env.GOOGLE_MAPS_API_KEY = 'g'
    expect(await schalte(true)).toBe(200)
  })

  it('doppelter Fahrzeugname im Team: 409 mit passender Meldung', async () => {
    const body = { name: 'Bus', fahrzeugtyp: 'wohnmobil', zulGesamtgewicht: 3500, eigengewicht: 2900 }
    const neu = async (b: object) => fahrzeugAnlegen(await anfrage('/api/transport-vehicles', 'POST', b), ohne)
    expect((await neu(body)).status).toBe(200)
    const doppelt = await neu(body)
    expect(doppelt.status).toBe(409)
    expect(((await doppelt.json()) as { error: string }).error).toContain('gibt es schon')
    const zweites = (await (await neu({ ...body, name: 'Bus 2' })).json()) as { data: { id: string } }
    const umbenennen = async (name: string) =>
      (await fahrzeugAendern(await anfrage('/api/transport-vehicles', 'PUT', { ...body, id: zweites.data.id, name }), ohne)).status
    expect(await umbenennen('Bus')).toBe(409)
    expect(await umbenennen('Bus 2')).toBe(200)
  })
})
