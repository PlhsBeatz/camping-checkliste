import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import type { D1Database } from '@cloudflare/workers-types'
import { describe, expect, it } from 'vitest'
import { buildBackupBundle } from '@/lib/data-backup/export-bundle'
import { importBackupBundle } from '@/lib/data-backup/import-bundle'
import { BACKUP_FORMAT_VERSION, type BackupBundle } from '@/lib/data-backup/types'
import { getEquipmentItems } from '@/lib/db/equipment'
import { importEquipment } from '@/lib/db/equipment-import'
import {
  createTransportVehicle,
  getTransportVehicleById,
  getTransportVehicles,
  replaceTransportVehicle,
  updateTransportVehicle,
} from '@/lib/db/transport'
import { BESTAND_MANDANT_ID as A } from '@/lib/mandanten/bestand'
import { asD1, schemaDb } from './helpers/sqlite-d1'

/** Fahrzeugnamen sind je Team eindeutig, nicht teamübergreifend (Migration 0099) */
const MIGRATION = '0099_transportmittel_anzeigename.sql'
const B = 'team-b'

const TEAMS = `
  INSERT INTO mandanten (id, name) VALUES ('${B}', 'Zweites Team');
  INSERT INTO mitreisenden_gruppe (id, name, mandant_id) VALUES ('g-a', 'Haushalt A', '${A}'), ('g-b', 'Haushalt B', '${B}');
`
/** Bestand vor der Migration: ein Fahrzeug mit Verweisen aus allen betroffenen Tabellen */
const BESTAND = `
  INSERT INTO transportmittel (id, name, zul_gesamtgewicht, eigengewicht, mandant_id) VALUES
    ('t-alt', 'Wohnwagen', 1500, 1100, '${A}'), ('t-box', 'Dachbox', 100, 20, '${A}');
  UPDATE transportmittel SET traeger_transport_id = 't-alt' WHERE id = 't-box';
  INSERT INTO transportmittel_festgewicht_manuell (id, transport_id, titel, gewicht) VALUES ('f1', 't-alt', 'Markise', 30);
  INSERT INTO hauptkategorien (id, titel, pauschal_transport_id) VALUES ('hk', 'Küche', 't-alt');
  INSERT INTO kategorien (id, titel, hauptkategorie_id, pauschal_transport_id) VALUES ('k', 'Geschirr', 'hk', 't-alt');
  INSERT INTO ausruestungsgegenstaende (id, was, kategorie_id, transport_id) VALUES ('ag', 'Topf', 'k', 't-alt');
  INSERT INTO urlaube (id, titel, startdatum, enddatum, reiseziel_name) VALUES ('u', 'Sommer', '2027-07-01', '2027-07-14', 'See');
  INSERT INTO urlaub_transportmittel (urlaub_id, transport_id) VALUES ('u', 't-alt');
  INSERT INTO packlisten (id, urlaub_id) VALUES ('p', 'u');
  INSERT INTO packlisten_eintraege (id, packliste_id, gegenstand_id, anzahl, transport_id) VALUES ('pe', 'p', 'ag', 1, 't-alt');
`

function verweise(raw: DatabaseSync) {
  const q = (sql: string) => raw.prepare(sql).all()
  return {
    fahrzeuge: q('SELECT id, name, traeger_transport_id FROM transportmittel ORDER BY id'),
    festgewicht: q('SELECT id, transport_id FROM transportmittel_festgewicht_manuell'),
    hauptkategorien: q('SELECT id, pauschal_transport_id FROM hauptkategorien'),
    kategorien: q('SELECT id, pauschal_transport_id FROM kategorien'),
    ausruestung: q('SELECT id, transport_id FROM ausruestungsgegenstaende'),
    urlaub: q('SELECT urlaub_id, transport_id FROM urlaub_transportmittel'),
    packliste: q('SELECT id, transport_id FROM packlisten_eintraege'),
  }
}

function neueDb(sql = TEAMS): { raw: DatabaseSync; db: D1Database } {
  const raw = schemaDb()
  raw.exec(sql)
  return { raw, db: asD1(raw) }
}

const eingabe = (mandantId: string, name: string) => ({
  name,
  zulGesamtgewicht: 1500,
  eigengewicht: 1100,
  gruppeId: mandantId === A ? 'g-a' : 'g-b',
})
const namen = async (db: D1Database, mandantId: string) =>
  (await getTransportVehicles(db, mandantId)).map((t) => t.name)

describe(MIGRATION, () => {
  it('lässt Fahrzeuge und alle Verweise unverändert', () => {
    const raw = schemaDb({ bis: MIGRATION })
    raw.exec(TEAMS + BESTAND)
    const vorher = verweise(raw)
    expect(vorher.ausruestung).toEqual([{ id: 'ag', transport_id: 't-alt' }])
    raw.exec(readFileSync(join(process.cwd(), 'migrations', MIGRATION), 'utf8'))
    expect(verweise(raw)).toEqual(vorher)
    expect(raw.prepare('PRAGMA foreign_key_check').all()).toEqual([])
  })

  it('bisheriger Code kann bis zum Deploy weiter anlegen und umbenennen', async () => {
    const { raw, db } = neueDb(TEAMS + BESTAND)
    raw.exec(`UPDATE transportmittel SET name = 'Caravan' WHERE id = 't-alt'`)
    expect(await namen(db, A)).toEqual(['Caravan', 'Dachbox'])
  })
})

describe('Fahrzeugname je Team', () => {
  it('zwei Teams legen „Wohnwagen“ an, auch neben einem Bestandsfahrzeug', async () => {
    const { db } = neueDb(TEAMS + BESTAND)
    const b = await createTransportVehicle(db, B, eingabe(B, 'Wohnwagen'))
    expect(b).not.toBeNull()
    expect(await namen(db, A)).toEqual(['Dachbox', 'Wohnwagen'])
    expect(await namen(db, B)).toEqual(['Wohnwagen'])
    // Im selben Team bleibt der Name eindeutig
    expect(await createTransportVehicle(db, A, eingabe(A, 'Wohnwagen'))).toBeNull()
    expect(await createTransportVehicle(db, B, eingabe(B, 'Wohnwagen'))).toBeNull()
  })

  it('beide Teams benennen auf denselben Namen um', async () => {
    const { db } = neueDb(TEAMS + BESTAND)
    const b = (await createTransportVehicle(db, B, eingabe(B, 'Anhänger')))!
    expect(await updateTransportVehicle(db, A, 't-alt', eingabe(A, 'Camper'))).toBe(true)
    expect(await updateTransportVehicle(db, B, b, eingabe(B, 'Camper'))).toBe(true)
    expect((await getTransportVehicleById(db, A, 't-alt'))?.name).toBe('Camper')
    expect((await getTransportVehicleById(db, B, b))?.name).toBe('Camper')
    // Verknüpfte Anzeigen lesen ebenfalls den sichtbaren Namen
    expect((await getEquipmentItems(db, A)).map((i) => i.transport_name)).toEqual(['Camper'])
  })

  it('beide Teams ersetzen „Wohnwagen“ am selben Tag durch „Wohnwagen“', async () => {
    const { db } = neueDb(TEAMS + BESTAND)
    const b = (await createTransportVehicle(db, B, eingabe(B, 'Wohnwagen')))!
    const neuA = await replaceTransportVehicle(db, A, 't-alt', '2027-01-01', eingabe(A, 'Wohnwagen'))
    const neuB = await replaceTransportVehicle(db, B, b, '2027-01-01', eingabe(B, 'Wohnwagen'))
    expect(neuA).not.toBeNull()
    expect(neuB).not.toBeNull()
    expect(await namen(db, A)).toEqual(['Dachbox', 'Wohnwagen', 'Wohnwagen (bis 2026-12-31)'])
    expect(await namen(db, B)).toEqual(['Wohnwagen', 'Wohnwagen (bis 2026-12-31)'])
    expect((await getEquipmentItems(db, A)).map((i) => i.transport_id)).toEqual([neuA!.newId])
  })

  it('Ausrüstungsimport legt ein Fahrzeug mit vergebenem Namen eines anderen Teams an', async () => {
    const { db } = neueDb(TEAMS + BESTAND)
    await importEquipment(
      db,
      B,
      {
        quelle: 'test',
        newHauptkategorien: [{ titel: 'Küche' }],
        newKategorien: [{ titel: 'Gas', hauptkategorie: { ref: 0 } }],
        newTransportmittel: [{ name: 'Wohnwagen', fahrzeugtyp: 'wohnwagen' }],
        newTags: [],
        create: [{ was: 'Topf', kategorie: { ref: 0 }, transport: { ref: 0 } }],
        update: [],
      },
      null
    )
    expect(await namen(db, B)).toEqual(['Wohnwagen'])
    expect((await getEquipmentItems(db, B)).map((i) => i.transport_name)).toEqual(['Wohnwagen'])
  })
})

describe('Datensicherung', () => {
  const optionen = { dryRun: false, mode: 'mergeById' } as const

  it('alte Sicherung (ohne anzeigename) lässt sich trotz Namensgleichheit einspielen', async () => {
    const { db } = neueDb(TEAMS + BESTAND)
    const datei: BackupBundle = {
      meta: { formatVersion: BACKUP_FORMAT_VERSION, exportedAt: '2026-12-01T00:00:00Z', domains: ['full'] },
      data: {
        transportmittel: [
          { id: 't-b', name: 'Wohnwagen', zul_gesamtgewicht: 1500, eigengewicht: 1100 },
          // ID gehört Team A: bleibt dort unverändert
          { id: 't-alt', name: 'gekapert', zul_gesamtgewicht: 1, eigengewicht: 1 },
        ],
      },
    }
    // Zweimal: auch das erneute Einspielen führt per ID zusammen
    for (let i = 0; i < 2; i++) {
      expect((await importBackupBundle(db, { mandantId: B }, datei, optionen)).errors).toEqual([])
      expect(await namen(db, B)).toEqual(['Wohnwagen'])
      expect(await namen(db, A)).toEqual(['Dachbox', 'Wohnwagen'])
    }
  })

  it.each(['team', 'plattform'] as const)('Export und Rückspielen (%s) stellt Namen und Verweise her', async (art) => {
    const { raw, db } = neueDb(TEAMS + BESTAND)
    const bereich = art === 'team' ? { mandantId: A } : 'plattform'
    await createTransportVehicle(db, A, eingabe(A, 'Neuwagen'))
    await createTransportVehicle(db, B, eingabe(B, 'Wohnwagen'))
    const { bundle } = await buildBackupBundle(db, bereich, {})
    const vorher = verweise(raw)

    // Bestandsfahrzeug nach der Sicherung umbenannt: Rückspielen holt den alten Namen zurück
    await updateTransportVehicle(db, A, 't-alt', eingabe(A, 'Camper'))
    expect((await importBackupBundle(db, bereich, bundle, optionen)).errors).toEqual([])
    expect(await namen(db, A)).toEqual(['Dachbox', 'Neuwagen', 'Wohnwagen'])
    expect(await namen(db, B)).toEqual(['Wohnwagen'])
    const nachher = verweise(raw)
    expect({ ...nachher, fahrzeuge: null }).toEqual({ ...vorher, fahrzeuge: null })
  })
})
