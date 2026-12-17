import type { DatabaseSync } from 'node:sqlite'
import type { D1Database } from '@cloudflare/workers-types'
import { beforeEach, describe, expect, it } from 'vitest'
import { resolveUrlaubZugriff, type ZugriffsKontext } from '@/lib/urlaub-zugriff'
import { getVacations } from '@/lib/db/vacations'
import { BESTAND_MANDANT_ID as A } from '@/lib/mandanten/bestand'
import { asD1, schemaDb } from './helpers/sqlite-d1'

/** Zugriff auf einen Urlaub nur im Eigentümer-Team des Urlaubs (#403) */
const B = 'team-b'
let raw: DatabaseSync
let db: D1Database

beforeEach(() => {
  raw = schemaDb()
  raw.exec(`
    INSERT INTO mandanten (id, name) VALUES ('${B}', 'Team B');
    INSERT INTO urlaube (id, titel, startdatum, enddatum, reiseziel_name, mandant_id)
      VALUES ('u-a', 'Sommer', '2027-07-01', '2027-07-10', 'See', '${A}');
    INSERT INTO mitreisende (id, name, mandant_id) VALUES ('m-a', 'Anna', '${A}'), ('m-b', 'Bert', '${B}');
    INSERT INTO urlaub_mitreisende (urlaub_id, mitreisender_id, mandant_id) VALUES ('u-a', 'm-a', '${A}');
  `)
  db = asD1(raw)
})

const ctx = (mandantId: string, role: ZugriffsKontext['role'], mitreisenderId: string | null): ZugriffsKontext => ({
  mandantId,
  role,
  mitreisenderId,
})

describe('resolveUrlaubZugriff je Team', () => {
  it('Admin und teilnehmendes Mitglied des Eigentümer-Teams haben Zugriff', async () => {
    expect((await resolveUrlaubZugriff(db, ctx(A, 'admin', null), 'u-a'))?.bearbeiten).toBe(true)
    expect(await resolveUrlaubZugriff(db, ctx(A, 'member', 'm-a'), 'u-a')).toMatchObject({
      packen: true,
      bearbeiten: false,
    })
  })

  it('aus einem anderen Team ist der Urlaub unbekannt – auch für Inhaber', async () => {
    expect(await resolveUrlaubZugriff(db, ctx(B, 'owner', null), 'u-a')).toBeNull()
    expect(await resolveUrlaubZugriff(db, ctx(B, 'member', 'm-a'), 'u-a')).toBeNull()
  })

  it('eine Teilnahme-Zeile eines fremden Teams öffnet den Urlaub nicht', async () => {
    raw.exec(`INSERT INTO urlaub_mitreisende (urlaub_id, mitreisender_id, mandant_id) VALUES ('u-a', 'm-b', '${B}')`)
    expect(await resolveUrlaubZugriff(db, ctx(A, 'member', 'm-b'), 'u-a')).toBeNull()
    // Die Urlaubsliste des Mitglieds folgt derselben Regel
    expect(await getVacations(db, A, 'm-b')).toEqual([])
    expect((await getVacations(db, A, 'm-a')).map((v) => v.id)).toEqual(['u-a'])
  })
})

describe('Gast (#406)', () => {
  it('teilnehmender Gast liest und packt, bearbeitet nicht; ohne Teilnahme kein Zugriff', async () => {
    expect(await resolveUrlaubZugriff(db, ctx(A, 'guest', 'm-a'), 'u-a')).toMatchObject({ packen: true, bearbeiten: false })
    raw.exec(`INSERT INTO mitreisende (id, name, mandant_id) VALUES ('m-gast', 'Gast', '${A}')`)
    expect(await resolveUrlaubZugriff(db, ctx(A, 'guest', 'm-gast'), 'u-a')).toBeNull()
    expect(await resolveUrlaubZugriff(db, ctx(A, 'guest', null), 'u-a')).toBeNull()
  })
})
