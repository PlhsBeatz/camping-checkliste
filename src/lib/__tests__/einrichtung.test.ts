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
import { ladeEinrichtungHinweise } from '@/lib/db/einrichtung-extras'
import type { EinrichtungDaten, EinrichtungExtras, EinrichtungHinweise } from '@/lib/einrichtung'
import { MODULE } from '@/lib/module'
import { defaultTransportIdsForDate } from '@/lib/transport-types'
import { getTransportVehicles } from '@/lib/db/transport'
import { GET, POST } from '@/app/api/onboarding/route'
import { GET as extrasLaden, POST as extrasSpeichern } from '@/app/api/onboarding/extras/route'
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

describe('Extras', () => {
  type Hinweise = EinrichtungHinweise | null
  const extras = async (userId?: string) => {
    const res = await extrasLaden(await anfrage('/api/onboarding/extras', 'GET', undefined, userId), ohne)
    return { status: res.status, data: ((await res.json()) as { data: EinrichtungExtras }).data }
  }
  const sendeExtra = async (body: unknown, userId?: string) =>
    (await extrasSpeichern(await anfrage('/api/onboarding/extras', 'POST', body, userId), ohne)).status
  const person = (userId: string, role: 'owner' | 'admin' | 'member') => ({ userId, role, mandantId: B })
  const hinweise = (p = person('u-b', 'owner')): Promise<Hinweise> =>
    ladeEinrichtungHinweise(asD1(raw), p, process.env as Record<string, unknown>)
  const namen = (d: EinrichtungExtras) => d.extras.map((e) => e.extra)
  const offen = (d: EinrichtungExtras) => d.extras.filter((e) => !e.erledigt).map((e) => e.extra)
  const modul = (name: string, spalte: 'aktiv' | 'gesperrt') =>
    raw.exec(`INSERT OR REPLACE INTO mandant_module (mandant_id, modul, ${spalte}) VALUES ('${B}', '${name}', 1)`)

  beforeEach(async () => {
    process.env.GOOGLE_MAPS_API_KEY = 'g'
    await sende({ aktion: 'reiseart', reiseart: 'wohnwagen' })
    await sende(personen())
    await sende({ aktion: 'fahrzeuge', fahrzeuge: [auto, wohnwagen], geschaetzt: true })
  })

  it('Bestandsteams ohne Einrichtungsstand bekommen nichts angeboten', async () => {
    raw.exec(`DELETE FROM app_einstellungen WHERE mandant_id = '${B}'`)
    expect((await extras()).data.extras).toEqual([])
    expect(await hinweise()).toBeNull()
  })

  it('erkennt an den Daten, was erledigt ist', async () => {
    expect(offen((await extras()).data)).toEqual(['heimatadresse', 'funktionen', 'mitpacker', 'urlaub'])
    raw.exec(`
      UPDATE users SET heimat_lat = 50, heimat_lng = 8 WHERE id = 'u-b';
      INSERT INTO einladungen (id, token, mandant_id, mitreisender_id, role, erstellt_von, ablauf)
        VALUES ('e1', 't1', '${B}', 'p-mia', 'standard', 'u-b', datetime('now', '-1 day'));
      INSERT INTO urlaube (id, mandant_id, titel, startdatum, enddatum, reiseziel_name)
        VALUES ('url-a', '${A}', 'Fremd', '2027-07-01', '2027-07-08', '');
    `)
    // Adresse aus einem anderen Team: offen, bis Google auch hier eingeschaltet ist
    expect(offen((await extras()).data)).toEqual(['heimatadresse', 'funktionen', 'mitpacker', 'urlaub'])
    modul('google_dienste', 'aktiv')
    // Abgelaufene Einladung und fremder Urlaub zählen nicht
    expect(offen((await extras()).data)).toEqual(['funktionen', 'mitpacker', 'urlaub'])
    raw.exec(`
      UPDATE einladungen SET ablauf = datetime('now', '+1 day') WHERE id = 'e1';
      INSERT INTO urlaube (id, mandant_id, titel, startdatum, enddatum, reiseziel_name)
        VALUES ('url-b', '${B}', 'Eigen', '2027-07-01', '2027-07-08', '');
    `)
    expect(offen((await extras()).data)).toEqual(['funktionen'])
  })

  it('richtet sich nach Sperren und Rolle', async () => {
    raw.exec(`
      INSERT INTO users (id, email, password_hash, role) VALUES ('u-ad', 'ad@example.test', 'x', 'standard');
      INSERT INTO mandant_mitglieder (user_id, mandant_id, rolle) VALUES ('u-ad', '${B}', 'admin');
    `)
    // Admin schaltet keine Module: Heimatadresse erst, wenn der Inhaber Google eingeschaltet hat
    expect(namen((await extras('u-ad')).data)).toEqual(['mitpacker', 'urlaub'])
    expect((await extras('u-ad')).data.module).toEqual([])
    modul('google_dienste', 'aktiv')
    expect(namen((await extras('u-ad')).data)).toEqual(['heimatadresse', 'mitpacker', 'urlaub'])
    // Mitglied: nur die eigene Heimatadresse, und nur über „Heute“
    expect((await extras('u-m')).status).toBe(403)
    expect(await hinweise(person('u-m', 'member'))).toEqual({ extras: ['heimatadresse'], geschaetzt: [] })

    modul('google_dienste', 'gesperrt')
    const ohneGoogle = (await extras()).data
    expect(namen(ohneGoogle)).toEqual(['funktionen', 'mitpacker', 'urlaub'])
    expect(ohneGoogle.moduleEingeschraenkt).toBe(true)
    expect(ohneGoogle.module.map((m) => m.modul)).not.toContain('google_dienste')
    expect(await hinweise(person('u-m', 'member'))).toBeNull()

    for (const m of MODULE) modul(m, 'gesperrt')
    expect(namen((await extras()).data)).toEqual(['mitpacker', 'urlaub'])
  })

  it('Funktionen: speichert die Auswahl ganz oder gar nicht, nur für Inhaber', async () => {
    modul('verbrauch', 'aktiv')
    expect(await sendeExtra({ aktion: 'funktionen', module: ['wartung'] }, 'u-m')).toBe(403)
    modul('rastplaetze', 'gesperrt')
    expect(await sendeExtra({ aktion: 'funktionen', module: ['wartung', 'rastplaetze'] })).toBe(409)
    const an = () => zaehle(`SELECT COUNT(*) AS n FROM mandant_module WHERE mandant_id = '${B}' AND aktiv = 1`)
    expect(an()).toBe(1)
    expect(await sendeExtra({ aktion: 'funktionen', module: ['wartung', 'checklisten'] })).toBe(200)
    const aktiv = (await extras()).data.module.filter((m) => m.aktiv).map((m) => m.modul)
    expect(aktiv).toEqual(['checklisten', 'wartung'])
    // Auch „nichts davon“ ist eine Antwort
    expect(await sendeExtra({ aktion: 'funktionen', module: [] })).toBe(200)
    expect(an()).toBe(0)
    expect(offen((await extras()).data)).not.toContain('funktionen')
  })

  it('Ausblenden gilt nur für das eigene Konto und lässt den Gewichtshinweis stehen', async () => {
    modul('google_dienste', 'aktiv')
    expect(await sendeExtra({ aktion: 'ausblenden' })).toBe(200)
    expect(await hinweise()).toEqual({ extras: [], geschaetzt: ['Auto', 'Wohnwagen'] })
    expect((await hinweise(person('u-m', 'member')))?.extras).toEqual(['heimatadresse'])
    // Der übrige Stand bleibt erhalten
    expect((await lade()).reiseart).toBe('wohnwagen')
  })

  it('Gewichtshinweis verschwindet mit echten Werten oder auf Bestätigung', async () => {
    expect((await hinweise())?.geschaetzt).toEqual(['Auto', 'Wohnwagen'])
    raw.exec(`UPDATE transportmittel SET eigengewicht = 1555 WHERE mandant_id = '${B}' AND fahrzeugtyp = 'auto'`)
    expect((await hinweise())?.geschaetzt).toEqual(['Wohnwagen'])
    expect(await sendeExtra({ aktion: 'gewichteBestaetigen' }, 'u-m')).toBe(403)
    expect(await sendeExtra({ aktion: 'gewichteBestaetigen' })).toBe(200)
    expect((await hinweise())?.geschaetzt).toEqual([])
  })
})
