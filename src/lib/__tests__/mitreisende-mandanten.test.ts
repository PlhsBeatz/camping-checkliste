import type { DatabaseSync } from 'node:sqlite'
import type { D1Database } from '@cloudflare/workers-types'
import { beforeEach, describe, expect, it } from 'vitest'
import {
  countMitreisendeInGruppe,
  createMitreisendenGruppe,
  createMitreisender,
  deleteMitreisendenGruppe,
  deleteMitreisender,
  getDefaultMitreisende,
  getMitreisende,
  getMitreisendeForVacation,
  getMitreisendenGruppen,
  getMitreisenderStammdaten,
  resolveDefaultGruppeId,
  setMitreisendeForVacation,
  updateMitreisendenGruppe,
  updateMitreisender,
} from '@/lib/db/mitreisende'
import {
  createInvitation,
  getInvitationByToken,
  getMitreisendeBerechtigungen,
  getMitreisendeBerechtigungenImTeam,
  setMitreisendeBerechtigungen,
} from '@/lib/db/users'
import { createVacation } from '@/lib/db/vacations'
import { BESTAND_MANDANT_ID as A } from '@/lib/mandanten/bestand'
import { asD1, schemaDb } from './helpers/sqlite-d1'

/** Team-Trennung von Mitreisenden, Haushalten, Rechten und Einladungen (#403) */
const B = 'team-b'
let raw: DatabaseSync
let db: D1Database

beforeEach(() => {
  raw = schemaDb()
  db = asD1(raw)
  raw.exec(`
    INSERT INTO mandanten (id, name) VALUES ('${B}', 'Zweites Team');
    INSERT INTO mitreisenden_gruppe (id, name, urlaub_standard_mitnehmen) VALUES ('g-a', 'Familie A', 1);
    INSERT INTO mitreisende (id, name, gruppe_id) VALUES ('m1', 'Anna', 'g-a');
    INSERT INTO mitreisende_berechtigungen (mitreisender_id, berechtigung) VALUES ('m1', 'can_pack_for_all');
    INSERT INTO users (id, email, password_hash, role) VALUES ('u1', 'a@example.test', 'x', 'admin');
  `)
})

async function urlaub(mandantId: string): Promise<string> {
  const v = await createVacation(db, mandantId, {
    titel: 'Sommer',
    startdatum: '2027-07-01',
    enddatum: '2027-07-10',
    reiseziel_name: 'See',
  })
  return v!.id
}

describe('Haushalte je Team', () => {
  it('Team B sieht, ändert und löscht keine Haushalte von Team A', async () => {
    expect(await getMitreisendenGruppen(db, B)).toEqual([])
    expect(await resolveDefaultGruppeId(db, B, true)).toBeNull()
    expect(await updateMitreisendenGruppe(db, B, 'g-a', { name: 'Fremd' })).toBe(false)
    expect(await updateMitreisendenGruppe(db, B, 'g-a', {})).toBe(false)
    expect(await countMitreisendeInGruppe(db, B, 'g-a')).toBe(0)
    raw.exec(`DELETE FROM mitreisende`)
    expect(await deleteMitreisendenGruppe(db, B, 'g-a')).toBe(false)
    expect((await getMitreisendenGruppen(db, A)).map((g) => g.name)).toEqual(['Familie A'])
  })
})

describe('Mitreisende je Team', () => {
  it('Team B sieht, ändert und löscht keine Mitreisenden von Team A', async () => {
    expect(await getMitreisende(db, B)).toEqual([])
    expect(await getDefaultMitreisende(db, B)).toEqual([])
    expect(await getMitreisenderStammdaten(db, B, 'm1')).toBeNull()
    expect(await updateMitreisender(db, B, 'm1', 'Fremd')).toBe(false)
    expect(await deleteMitreisender(db, B, 'm1')).toBe(false)
    expect((await getMitreisende(db, A)).map((m) => m.name)).toEqual(['Anna'])
  })

  it('anlegen nur mit Haushalt des eigenen Teams; ohne Haushalt verständlicher Fehler', async () => {
    await expect(createMitreisender(db, B, 'Bert')).rejects.toThrow(/Haushalt anlegen/)
    await expect(createMitreisender(db, B, 'Bert', { gruppeId: 'g-a' })).rejects.toThrow(/existiert nicht/)
    const gB = await createMitreisendenGruppe(db, B, 'Familie B', { urlaubStandardMitnehmen: true })
    const mB = await createMitreisender(db, B, 'Bert')
    expect(raw.prepare(`SELECT gruppe_id, mandant_id FROM mitreisende WHERE id = ?`).get(mB!)).toEqual({
      gruppe_id: gB,
      mandant_id: B,
    })
    await expect(updateMitreisender(db, B, mB!, 'Bert', { gruppeId: 'g-a' })).rejects.toThrow(/existiert nicht/)
    expect((await getDefaultMitreisende(db, B)).map((m) => m.name)).toEqual(['Bert'])
  })
})

describe('Mitreisende im Urlaub je Team', () => {
  it('nur eigene Mitreisende und Fahrzeuge; fremder Urlaub → null', async () => {
    await createMitreisendenGruppe(db, B, 'Familie B')
    const mB = await createMitreisender(db, B, 'Bert')
    const vB = await urlaub(B)
    const vA = await urlaub(A)
    raw.exec(`INSERT INTO transportmittel (id, name, zul_gesamtgewicht, eigengewicht) VALUES ('t-a', 'Auto A', 2000, 1500)`)

    expect(await setMitreisendeForVacation(db, B, vA, [mB!])).toBeNull()
    expect(await setMitreisendeForVacation(db, B, vB, [mB!, 'm1'], { [mB!]: 't-a' })).toBe(true)
    const imUrlaub = await getMitreisendeForVacation(db, B, vB)
    expect(imUrlaub.map((m) => [m.name, m.sitz_transport_id])).toEqual([['Bert', null]])
    expect(raw.prepare(`SELECT mandant_id FROM urlaub_mitreisende WHERE urlaub_id = ?`).all(vB)).toEqual([
      { mandant_id: B },
    ])
    // Team A liest den Urlaub von B nicht
    expect(await getMitreisendeForVacation(db, A, vB)).toEqual([])
  })
})

describe('Rechte und Einladungen je Team', () => {
  it('Rechte nur für Mitreisende des Teams', async () => {
    expect(await getMitreisendeBerechtigungen(db, B, 'm1')).toEqual([])
    expect(await setMitreisendeBerechtigungen(db, B, 'm1', [])).toBeNull()
    expect(await getMitreisendeBerechtigungen(db, A, 'm1')).toEqual(['can_pack_for_all'])
    // Fremde/unbekannte Mitreisende → null (Route antwortet 404, #416)
    expect(await getMitreisendeBerechtigungenImTeam(db, B, 'm1')).toBeNull()
    expect(await getMitreisendeBerechtigungenImTeam(db, A, 'gibt-es-nicht')).toBeNull()
    expect(await getMitreisendeBerechtigungenImTeam(db, A, 'm1')).toEqual(['can_pack_for_all'])
    expect(await setMitreisendeBerechtigungen(db, A, 'm1', ['a', 'a', 'b'])).toBe(true)
    expect(raw.prepare(`SELECT berechtigung, mandant_id FROM mitreisende_berechtigungen ORDER BY 1`).all()).toEqual([
      { berechtigung: 'a', mandant_id: A },
      { berechtigung: 'b', mandant_id: A },
    ])
  })

  it('Einladung nur für Mitreisende des einladenden Teams', async () => {
    expect(await createInvitation(db, B, 'm1', 'member', 'u1')).toBeNull()
    const invite = await createInvitation(db, A, 'm1', 'member', 'u1')
    const gelesen = await getInvitationByToken(db, invite!.token)
    expect(gelesen).toMatchObject({ mandant_id: A, mitreisender_id: 'm1', mitreisender_name: 'Anna' })
  })
})
