import type { DatabaseSync } from 'node:sqlite'
import type { D1Database } from '@cloudflare/workers-types'
import { beforeEach, describe, expect, it } from 'vitest'
import {
  archiveCampingplatz,
  createCampingplatz,
  createCampingplatzFoto,
  deleteCampingplatz,
  deleteCampingplatzFoto,
  getCampingplaetze,
  getCampingplaetzeForVacation,
  getPlaetzeDerUrlaube,
  getCampingplatzById,
  getCampingplatzFotos,
  getCampingStaysForVacation,
  getUrlaubCountForCampingplatz,
  reorderCampingplatzFotos,
  setCampingplatzCoverFoto,
  setCampingplaetzeForVacation,
  updateCampingplatz,
  updateCampingStayStellplatz,
} from '@/lib/db/campingplaetze'
import { confirmBookingImport, getEmailsForStay, updateCampingStayBooking } from '@/lib/booking-db'
import { listCampingplaetzeForDataCheckAlleTeams } from '@/lib/campingplatz-change-check'
import { listCampingplaetzeForPlatzplanResearchAlleTeams } from '@/lib/platzplan-research'
import { listUsersWithRestzahlungPush } from '@/lib/restzahlung-push-reminders'
import {
  createRastplatz,
  deleteRastplatz,
  getRastplaetze,
  getRastplaetzeForHub,
  getRastplatzById,
  updateRastplatz,
} from '@/lib/db/rastplaetze'
import { createVacation, getVacation } from '@/lib/db/vacations'
import { BESTAND_MANDANT_ID as A } from '@/lib/mandanten/bestand'
import { asD1, schemaDb } from './helpers/sqlite-d1'

/** Team-Trennung von Campingplätzen, Fotos, Aufenthalten und Rastplätzen (#403) */
const B = 'team-b'
let raw: DatabaseSync
let db: D1Database

beforeEach(() => {
  raw = schemaDb()
  db = asD1(raw)
  raw.exec(`INSERT INTO mandanten (id, name) VALUES ('${B}', 'Zweites Team');`)
})

async function platz(mandantId: string, name = 'Seeblick'): Promise<string> {
  const cp = await createCampingplatz(db, mandantId, {
    name,
    land: 'Deutschland',
    bundesland: null,
    ort: 'Waren',
    platz_typ: 'Urlaubsplatz',
  })
  return cp!.id
}

async function urlaub(mandantId: string): Promise<string> {
  const v = await createVacation(db, mandantId, {
    titel: 'Sommer',
    startdatum: '2027-07-01',
    enddatum: '2027-07-10',
    reiseziel_name: 'See',
  })
  return v!.id
}

describe('Campingplätze je Team', () => {
  it('Team B sieht, ändert, archiviert und löscht keine Plätze von Team A', async () => {
    const cpA = await platz(A)
    expect((await getCampingplaetze(db, A)).map((c) => c.id)).toEqual([cpA])
    expect(await getCampingplaetze(db, B)).toEqual([])
    expect(await getCampingplatzById(db, B, cpA)).toBeNull()

    expect(await updateCampingplatz(db, B, cpA, { name: 'Gekapert' })).toBeNull()
    expect(await archiveCampingplatz(db, B, cpA)).toBe(false)
    expect(await deleteCampingplatz(db, B, cpA)).toBe(false)

    const unveraendert = await getCampingplatzById(db, A, cpA)
    expect(unveraendert?.name).toBe('Seeblick')
    expect(unveraendert?.is_archived).toBe(false)

    expect((await updateCampingplatz(db, A, cpA, { name: 'Neu' }))?.name).toBe('Neu')
    expect(await deleteCampingplatz(db, A, cpA)).toBe(true)
  })
})

describe('Fotos je Team', () => {
  it('Fotos nur am eigenen Platz; Cover, Reihenfolge und Löschen bleiben im Team', async () => {
    const cpA = await platz(A)
    expect(
      await createCampingplatzFoto(db, B, { campingplatz_id: cpA, source: 'upload' })
    ).toBeNull()

    const f1 = await createCampingplatzFoto(db, A, { campingplatz_id: cpA, source: 'upload' })
    const f2 = await createCampingplatzFoto(db, A, { campingplatz_id: cpA, source: 'upload' })
    expect(f1?.is_cover).toBe(true)
    expect(raw.prepare('SELECT DISTINCT mandant_id AS m FROM campingplatz_fotos').all()).toEqual([
      { m: A },
    ])

    expect(await getCampingplatzFotos(db, B, cpA)).toEqual([])
    expect(await setCampingplatzCoverFoto(db, B, cpA, f2!.id)).toBe(false)
    await reorderCampingplatzFotos(db, B, cpA, [f2!.id, f1!.id])
    expect((await deleteCampingplatzFoto(db, B, cpA, f1!.id)).deleted).toBe(false)

    const fotos = await getCampingplatzFotos(db, A, cpA)
    expect(fotos.map((f) => f.id)).toEqual([f1!.id, f2!.id])
    expect(fotos.find((f) => f.is_cover)?.id).toBe(f1!.id)

    // Im eigenen Team: Cover löschen → nächstes Foto wird Cover
    expect((await deleteCampingplatzFoto(db, A, cpA, f1!.id)).deleted).toBe(true)
    const rest = await getCampingplatzFotos(db, A, cpA)
    expect(rest.map((f) => [f.id, f.is_cover])).toEqual([[f2!.id, true]])
  })
})

describe('Aufenthalte je Team', () => {
  it('Urlaub von Team B nimmt keine Plätze von Team A auf', async () => {
    const cpA = await platz(A)
    const cpB = await platz(B, 'Waldrand')
    const vB = await urlaub(B)

    expect(
      await setCampingplaetzeForVacation(db, B, vB, [
        { campingplatz_id: cpA, start_datum: '2027-07-01', end_datum: '2027-07-05' },
        { campingplatz_id: cpB, start_datum: '2027-07-05', end_datum: '2027-07-09' },
      ])
    ).toBe(true)

    expect((await getCampingplaetzeForVacation(db, B, vB)).map((c) => c.id)).toEqual([cpB])
    expect(await getUrlaubCountForCampingplatz(db, A, cpA)).toBe(0)
    // Reisedaten nur aus dem eigenen Aufenthalt
    const v = await getVacation(db, B, vB)
    expect([v?.startdatum, v?.enddatum]).toEqual(['2027-07-05', '2027-07-09'])
  })

  it('Fremder Urlaub, Aufenthalt, Buchung, Stellplatz und Mails sind wie unbekannt', async () => {
    const cpA = await platz(A)
    const vA = await urlaub(A)
    expect(await setCampingplaetzeForVacation(db, B, vA, [{ campingplatz_id: cpA }])).toBe(false)
    expect(await setCampingplaetzeForVacation(db, A, vA, [{ campingplatz_id: cpA }])).toBe(true)

    const stay = (await getCampingStaysForVacation(db, A, vA))[0]!
    expect(stay).toBeDefined()
    expect(await getCampingStaysForVacation(db, B, vA)).toEqual([])
    expect(await getCampingplaetzeForVacation(db, B, vA)).toEqual([])

    expect(await updateCampingStayBooking(db, B, stay.id, { buchungsstatus: 'gebucht' })).toBeNull()
    expect(
      await updateCampingStayStellplatz(db, B, stay.id, {
        stellplatz_lat: 53.5,
        stellplatz_lng: 12.7,
        wohnwagen_heading_deg: 90,
      })
    ).toBe(false)
    raw.exec(
      `INSERT INTO urlaub_campingplatz_emails (id, stay_id, email_typ) VALUES ('e1', '${stay.id}', 'sonstiges')`
    )
    expect(await getEmailsForStay(db, B, stay.id)).toEqual([])
    expect((await getEmailsForStay(db, A, stay.id)).map((e) => e.id)).toEqual(['e1'])

    const nachher = (await getCampingStaysForVacation(db, A, vA))[0]!
    expect(nachher.buchungsstatus ?? null).toBeNull()
    expect(nachher.stellplatz_lat ?? null).toBeNull()

    // Löschen eines Urlaubs-Aufenthalts von Team B aus geht nicht
    expect(await setCampingplaetzeForVacation(db, B, vA, [])).toBe(false)
    expect(await getCampingStaysForVacation(db, A, vA)).toHaveLength(1)
  })
})

describe('Rastplätze je Team', () => {
  it('Team B sieht, ändert und löscht keine Rastplätze von Team A', async () => {
    const vB = await urlaub(B)
    const r = await createRastplatz(db, A, {
      name: 'Parkplatz Süd',
      bewertung: 'empfehlung',
      kategorie: 'parkplatz',
      lat: 52.1,
      lng: 11.2,
      // Urlaub eines anderen Teams wird nicht verknüpft
      entdeckt_urlaub_id: vB,
    })
    expect(r).not.toBeNull()
    expect(r!.entdeckt_urlaub_id).toBeNull()

    expect(await getRastplaetze(db, B)).toEqual([])
    expect(await getRastplaetzeForHub(db, B)).toEqual([])
    expect(await getRastplatzById(db, B, r!.id)).toBeNull()
    expect(await updateRastplatz(db, B, r!.id, { name: 'Gekapert' })).toBeNull()
    expect(await deleteRastplatz(db, B, r!.id)).toBe(false)

    expect((await getRastplatzById(db, A, r!.id))?.name).toBe('Parkplatz Süd')
    expect((await getRastplaetzeForHub(db, A)).map((x) => x.id)).toEqual([r!.id])
    expect(await deleteRastplatz(db, A, r!.id)).toBe(true)
  })
})

describe('Buchungsmail einem Aufenthalt zuordnen', () => {
  it('nur mit Urlaub und Platz des Teams; die Mail erbt das Team des Aufenthalts', async () => {
    const cpA = await platz(A)
    const cpB = await platz(B, 'Waldrand')
    const vA = await urlaub(A)
    const vB = await urlaub(B)
    raw.exec(
      `INSERT INTO booking_import_pending (id, mandant_id, quelle, betreff) VALUES ('p1', '${B}', 'gmail', 'Ihre Buchung')`
    )
    const basis = { pending_id: 'p1', booking: { buchungsstatus: 'gebucht' as const } }

    // Import von Team B aus Team A heraus (#403)
    expect(await confirmBookingImport(db, A, { ...basis, urlaub_id: vA, campingplatz_id: cpA })).toBeNull()




    // Urlaub von Team A aus Team B heraus, fremder Platz im eigenen Urlaub
    expect(await confirmBookingImport(db, B, { ...basis, urlaub_id: vA, campingplatz_id: cpA })).toBeNull()
    expect(await confirmBookingImport(db, B, { ...basis, urlaub_id: vB, campingplatz_id: cpA })).toBeNull()
    expect(await getCampingStaysForVacation(db, B, vB)).toEqual([])

    const res = await confirmBookingImport(db, B, {
      ...basis,
      urlaub_id: vB,
      campingplatz_id: cpB,
      start_datum: '2027-07-02',
      end_datum: '2027-07-06',
    })
    expect(res).not.toBeNull()
    const mails = await getEmailsForStay(db, B, res!.stay_id)
    expect(mails).toHaveLength(1)
    expect(raw.prepare('SELECT mandant_id AS m FROM urlaub_campingplatz_emails').all()).toEqual([{ m: B }])
    expect(await getEmailsForStay(db, A, res!.stay_id)).toEqual([])
    const [stay] = await getCampingStaysForVacation(db, B, vB)
    expect(stay?.buchungsstatus).toBe('gebucht')
  })
})

describe('Cron über alle Teams', () => {
  it('liefert fällige Plätze samt Team', async () => {
    const cpA = await platz(A)
    const cpB = await platz(B, 'Waldrand')
    // Neue Plätze gelten als frisch geprüft – hier als nie geprüft markieren
    raw.exec(`UPDATE campingplaetze SET webseite = 'https://example.test', daten_geprueft_am = NULL`)
    const pruefung = await listCampingplaetzeForDataCheckAlleTeams(db, 12)
    expect(pruefung).toEqual(
      expect.arrayContaining([
        { id: cpA, mandantId: A },
        { id: cpB, mandantId: B },
      ])
    )
    // Platzplan-Suche nutzt KI – nur Teams mit eingeschalteter KI-Recherche (#255)
    expect(await listCampingplaetzeForPlatzplanResearchAlleTeams(db, 8)).toEqual(
      expect.not.arrayContaining([{ id: cpB, mandantId: B }])
    )
    raw.exec(`INSERT INTO mandant_module (mandant_id, modul, aktiv) VALUES ('${B}', 'ki_recherche', 1)`)
    const platzplan = await listCampingplaetzeForPlatzplanResearchAlleTeams(db, 8)
    expect(platzplan).toEqual(
      expect.arrayContaining([
        { id: cpA, mandantId: A },
        { id: cpB, mandantId: B },
      ])
    )
  })

  it('Restzahlungs-Push nur an Admins und Owner des eigenen Teams', async () => {
    // Maßgeblich ist die Rolle im Team, nicht die alte users.role
    raw.exec(`
      INSERT INTO users (id, email, password_hash, role, push_notifications_enabled) VALUES
        ('u-owner-a', 'oa@example.test', 'x', 'admin', 1),
        ('u-gast-a', 'ga@example.test', 'x', 'admin', 1),
        ('u-member-a', 'ma@example.test', 'x', 'admin', 1),
        ('u-admin-b', 'ab@example.test', 'x', 'admin', 1);
      INSERT INTO mandant_mitglieder (user_id, mandant_id, rolle) VALUES
        ('u-owner-a', '${A}', 'owner'),
        ('u-gast-a', '${A}', 'guest'),
        ('u-member-a', '${A}', 'member'),
        ('u-admin-b', '${B}', 'admin');
      INSERT INTO push_subscriptions (id, user_id, endpoint, subscription_json) VALUES
        ('s1', 'u-owner-a', 'https://push.test/1', '{}'),
        ('s2', 'u-gast-a', 'https://push.test/2', '{}'),
        ('s3', 'u-member-a', 'https://push.test/3', '{}'),
        ('s4', 'u-admin-b', 'https://push.test/4', '{}');
    `)
    expect(await listUsersWithRestzahlungPush(db, A)).toEqual(['u-owner-a'])
    expect(await listUsersWithRestzahlungPush(db, B)).toEqual(['u-admin-b'])
  })
})

describe('Plätze der Urlaubsliste', () => {
  it('fasst Zeitraum und dringlichsten Buchungsstatus je Platz zusammen, nur im eigenen Team', async () => {
    const [vA, cp] = [await urlaub(A), await platz(A)]
    await setCampingplaetzeForVacation(db, A, vA, [
      { campingplatz_id: cp, start_datum: '2027-07-01', end_datum: '2027-07-03' },
      { campingplatz_id: cp, start_datum: '2027-07-05', end_datum: '2027-07-08' },
    ])
    raw.exec("UPDATE urlaub_campingplaetze SET buchungsstatus = 'gebucht'")
    const lade = async () => (await getPlaetzeDerUrlaube(db, A, { userId: 'u1' }))[vA]!
    expect(await lade()).toMatchObject([
      { id: cp, aufenthalt_von: '2027-07-01', aufenthalt_bis: '2027-07-08', buchungsstatus: 'gebucht' },
    ])
    raw.exec("UPDATE urlaub_campingplaetze SET buchungsstatus = 'angefragt' WHERE start_datum = '2027-07-05'")
    expect((await lade())[0]!.buchungsstatus).toBe('angefragt')
    raw.exec("UPDATE urlaub_campingplaetze SET buchungsstatus = NULL WHERE start_datum = '2027-07-05'")
    expect((await lade())[0]!.buchungsstatus).toBeNull()
    expect(await getPlaetzeDerUrlaube(db, B, { userId: 'u1' })).toEqual({})
  })

  it('liefert die Anfahrt der eigenen Person und nur Urlaube mit eigener Teilnahme', async () => {
    const [v1, v2, cp] = [await urlaub(A), await urlaub(A), await platz(A)]
    for (const v of [v1, v2]) {
      await setCampingplaetzeForVacation(db, A, v, [{ campingplatz_id: cp, start_datum: '2027-07-01', end_datum: '2027-07-03' }])
    }
    raw.exec(`
      INSERT INTO users (id, email, password_hash, role, heimat_lat, heimat_lng) VALUES
        ('u1', 'u1@test.de', 'x', 'admin', 50, 8), ('u2', 'u2@test.de', 'x', 'admin', NULL, NULL);
      INSERT INTO campingplatz_routen_cache (user_id, campingplatz_id, distance_km, duration_min, provider) VALUES
        ('u1', '${cp}', 412.4, 300, 'google'), ('u2', '${cp}', 99, 60, 'google');
      INSERT INTO mitreisenden_gruppe (id, name, mandant_id) VALUES ('g1', 'Haushalt', '${A}');
      INSERT INTO mitreisende (id, name, gruppe_id) VALUES ('m1', 'Anna', 'g1');
      INSERT INTO urlaub_mitreisende (urlaub_id, mitreisender_id) VALUES ('${v1}', 'm1');
    `)
    expect((await getPlaetzeDerUrlaube(db, A, { userId: 'u1' }))[v1]![0]!.anfahrt_km).toBe(412.4)
    // Ohne Heimatadresse gilt ein alter Cache-Eintrag nicht
    expect((await getPlaetzeDerUrlaube(db, A, { userId: 'u2' }))[v1]![0]!.anfahrt_km).toBeNull()
    expect(Object.keys(await getPlaetzeDerUrlaube(db, A, { userId: 'u1' })).sort()).toEqual([v1, v2].sort())
    expect(Object.keys(await getPlaetzeDerUrlaube(db, A, { userId: 'u1', mitreisenderId: 'm1' }))).toEqual([v1])
  })
})
