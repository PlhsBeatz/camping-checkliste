import type { DatabaseSync } from 'node:sqlite'
import type { D1Database } from '@cloudflare/workers-types'
import { beforeEach, describe, expect, it } from 'vitest'
import {
  createVacation,
  deleteVacation,
  getVacation,
  getVacationAlleTeams,
  getVacations,
  getVacationsAlleTeams,
  updateVacation,
} from '@/lib/db/vacations'
import {
  createTransportVehicle,
  createTransportVehicleFestgewichtManuell,
  deleteTransportVehicle,
  deleteTransportVehicleFestgewichtManuell,
  getTransportVehicleById,
  getTransportVehicleFestgewichtManuell,
  getTransportVehicles,
  getTransportVehiclesWithFestgewicht,
  getVacationTransportIds,
  inactivateTransportVehicle,
  isTransportVehicleInUse,
  replaceTransportVehicle,
  setVacationTransports,
  transportVerweiseImTeam,
  updateTransportVehicle,
} from '@/lib/db/transport'
import { loadTripPackProfiles } from '@/lib/packing-trip-match'
import { BESTAND_MANDANT_ID as A } from '@/lib/mandanten/bestand'
import { asD1, schemaDb } from './helpers/sqlite-d1'

/** Team-Trennung von Urlauben und Transportmitteln (#403) gegen das echte Schema */
const B = 'team-b'
let raw: DatabaseSync
let db: D1Database

beforeEach(() => {
  raw = schemaDb()
  db = asD1(raw)
  raw.exec(`
    INSERT INTO mandanten (id, name) VALUES ('${B}', 'Zweites Team');
    INSERT INTO mitreisenden_gruppe (id, name, mandant_id) VALUES ('g-a', 'Haushalt A', '${A}');
    INSERT INTO mitreisenden_gruppe (id, name, mandant_id) VALUES ('g-b', 'Haushalt B', '${B}');
  `)
})

function mandantVon(tabelle: string, where: string, ...args: string[]): string | undefined {
  return (raw.prepare(`SELECT mandant_id FROM ${tabelle} WHERE ${where}`).get(...args) as
    | { mandant_id: string }
    | undefined)?.mandant_id
}

async function urlaub(mandantId: string, titel: string, startdatum = '2027-07-01') {
  const v = await createVacation(db, mandantId, {
    titel,
    startdatum,
    enddatum: '2027-07-14',
    reiseziel_name: 'See',
  })
  if (!v) throw new Error('Urlaub nicht angelegt')
  return v
}

async function fahrzeug(mandantId: string, name: string) {
  // Haushalte gehören zum Mitreisenden-Modul (noch ohne Team-Filter) – hier explizit je Team
  const gruppeId = mandantId === A ? 'g-a' : 'g-b'
  const id = await createTransportVehicle(db, mandantId, {
    name,
    zulGesamtgewicht: 3500,
    eigengewicht: 2800,
    gruppeId,
  })
  if (!id) throw new Error('Fahrzeug nicht angelegt')
  return id
}

describe('Urlaube je Team', () => {
  it('Anlegen setzt das Team an Urlaub und Packliste; Listen zeigen nur das eigene Team', async () => {
    const va = await urlaub(A, 'Sommer A')
    const vb = await urlaub(B, 'Sommer B')
    expect(mandantVon('urlaube', 'id = ?', va.id)).toBe(A)
    expect(mandantVon('packlisten', 'urlaub_id = ?', vb.id)).toBe(B)
    expect((await getVacations(db, A)).map((v) => v.titel)).toEqual(['Sommer A'])
    expect((await getVacations(db, B)).map((v) => v.titel)).toEqual(['Sommer B'])
    expect(await getVacation(db, A, vb.id)).toBeNull()
    // Crons sehen alle Teams, jeweils mit Team
    const alle = await getVacationsAlleTeams(db)
    expect(alle.map((v) => v.mandant_id).sort()).toEqual([A, B])
    expect((await getVacationAlleTeams(db, vb.id))?.mandant_id).toBe(B)
  })

  it('fremde Urlaube lassen sich weder ändern noch löschen', async () => {
    const vb = await urlaub(B, 'Sommer B')
    expect(await updateVacation(db, A, vb.id, { titel: 'gekapert' })).toBeNull()
    expect(await deleteVacation(db, A, vb.id)).toBe(false)
    expect((await getVacation(db, B, vb.id))?.titel).toBe('Sommer B')

    expect((await updateVacation(db, B, vb.id, { titel: 'Herbst B' }))?.titel).toBe('Herbst B')
    expect(await deleteVacation(db, B, vb.id)).toBe(true)
    // Packliste hängt per CASCADE am Urlaub
    expect(mandantVon('packlisten', 'urlaub_id = ?', vb.id)).toBeUndefined()
  })

  it('Reiseprofile für Packhinweise nur aus dem eigenen Team', async () => {
    const va = await urlaub(A, 'Sommer A')
    await urlaub(B, 'Sommer B')
    expect([...(await loadTripPackProfiles(db, A)).keys()]).toEqual([va.id])
  })
})

describe('Transportmittel je Team', () => {
  it('Lesen, Ändern, Inaktivieren und Löschen nur im eigenen Team', async () => {
    const ta = await fahrzeug(A, 'Bus A')
    const tb = await fahrzeug(B, 'Bus B')
    expect(mandantVon('transportmittel', 'id = ?', tb)).toBe(B)
    expect((await getTransportVehicles(db, A)).map((t) => t.name)).toEqual(['Bus A'])
    expect(await getTransportVehicleById(db, A, tb)).toBeNull()

    const input = { name: 'gekapert', zulGesamtgewicht: 1, eigengewicht: 1, gruppeId: 'g-a' }
    expect(await updateTransportVehicle(db, A, tb, input)).toBe(false)
    expect(await inactivateTransportVehicle(db, A, tb)).toBe(false)
    expect(await deleteTransportVehicle(db, A, tb)).toBe(false)
    expect((await getTransportVehicleById(db, B, tb))?.name).toBe('Bus B')

    expect(await updateTransportVehicle(db, A, ta, { ...input, name: 'Bus A2' })).toBe(true)
    expect(await deleteTransportVehicle(db, A, ta)).toBe(true)
  })

  it('Verweise auf Träger/Nachfolger nur auf Fahrzeuge des Teams', async () => {
    const ta = await fahrzeug(A, 'Bus A')
    const tb = await fahrzeug(B, 'Bus B')
    expect(await transportVerweiseImTeam(db, A, [ta, null, undefined])).toBe(true)
    expect(await transportVerweiseImTeam(db, A, [ta, tb])).toBe(false)
    expect(await transportVerweiseImTeam(db, A, [])).toBe(true)
  })

  it('Urlaubs-Fahrzeuge: fremde Fahrzeuge und fremde Urlaube werden übergangen', async () => {
    const va = await urlaub(A, 'Sommer A')
    const vb = await urlaub(B, 'Sommer B')
    const ta = await fahrzeug(A, 'Bus A')
    const tb = await fahrzeug(B, 'Bus B')

    expect(await setVacationTransports(db, A, va.id, [ta, tb])).toBe(true)
    expect(await getVacationTransportIds(db, A, va.id)).toEqual([ta])
    expect(mandantVon('urlaub_transportmittel', 'urlaub_id = ? AND transport_id = ?', va.id, ta)).toBe(A)

    await setVacationTransports(db, A, vb.id, [ta])
    expect(await getVacationTransportIds(db, B, vb.id)).toEqual([])

    // Nutzung zählt nur im eigenen Team; fremdes Fahrzeug gilt als unbekannt
    expect(await isTransportVehicleInUse(db, A, ta)).toBe(true)
    expect(await isTransportVehicleInUse(db, A, tb)).toBe(false)
    expect(await isTransportVehicleInUse(db, B, ta)).toBe(false)
  })

  it('manuelle Festgewichte nur an Fahrzeugen des Teams', async () => {
    const ta = await fahrzeug(A, 'Bus A')
    const tb = await fahrzeug(B, 'Bus B')
    expect(await createTransportVehicleFestgewichtManuell(db, A, tb, 'Markise', 30)).toBeNull()
    const fb = await createTransportVehicleFestgewichtManuell(db, B, tb, 'Markise', 30)
    expect(fb).not.toBeNull()
    expect(mandantVon('transportmittel_festgewicht_manuell', 'id = ?', fb!)).toBe(B)
    await createTransportVehicleFestgewichtManuell(db, A, ta, 'Träger', 10)

    expect(await getTransportVehicleFestgewichtManuell(db, A, tb)).toEqual([])
    expect(await deleteTransportVehicleFestgewichtManuell(db, A, fb!)).toBe(false)
    const mitGewicht = await getTransportVehiclesWithFestgewicht(db, A)
    expect(mitGewicht.map((t) => [t.name, t.festgewichtTotal])).toEqual([['Bus A', 10]])
  })

  it('Ersetzen: nur eigenes Fahrzeug, biegt nur Urlaube des Teams um', async () => {
    const va = await urlaub(A, 'Zukunft A', '2027-08-01')
    const ta = await fahrzeug(A, 'Bus A')
    const tb = await fahrzeug(B, 'Bus B')
    await setVacationTransports(db, A, va.id, [ta])

    const neu = { name: 'Bus neu', zulGesamtgewicht: 3500, eigengewicht: 2900, gruppeId: 'g-a' }
    expect(await replaceTransportVehicle(db, A, tb, '2027-01-01', neu)).toBeNull()

    const r = await replaceTransportVehicle(db, A, ta, '2027-01-01', neu)
    expect(r).not.toBeNull()
    expect(mandantVon('transportmittel', 'id = ?', r!.newId)).toBe(A)
    expect(await getVacationTransportIds(db, A, va.id)).toEqual([r!.newId])
    expect((await getTransportVehicleById(db, B, tb))?.name).toBe('Bus B')
  })
})
