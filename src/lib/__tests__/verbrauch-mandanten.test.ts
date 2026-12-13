import type { DatabaseSync } from 'node:sqlite'
import type { D1Database } from '@cloudflare/workers-types'
import { beforeEach, describe, expect, it } from 'vitest'
import {
  activateVerbrauchMediumFromKatalog,
  createCustomVerbrauchMedium,
  createVerbrauchEreignis,
  createVerbrauchMessung,
  deleteVerbrauchEreignis,
  deleteVerbrauchMedium,
  deleteVerbrauchMessung,
  getOpenVerbrauchEndstandMessungen,
  getVerbrauchMedien,
  getVerbrauchMedienAusruestungLinks,
  getVerbrauchMessung,
  getVerbrauchMessungen,
  getVerbrauchMessungenForReichweite,
  setVerbrauchMediumAusruestung,
  updateVerbrauchMedium,
  updateVerbrauchMessung,
  verbrauchReferenzenImTeam,
} from '@/lib/db/verbrauch'
import { BESTAND_MANDANT_ID as A } from '@/lib/mandanten/bestand'
import { asD1, schemaDb } from './helpers/sqlite-d1'

/** Team-Trennung des Verbrauchs (#403) gegen das echte Schema inkl. Migration 0085 */
const B = 'team-b'
let raw: DatabaseSync
let db: D1Database

beforeEach(() => {
  raw = schemaDb()
  db = asD1(raw)
  raw.exec(`
    INSERT INTO mandanten (id, name) VALUES ('${B}', 'Zweites Team');
    INSERT INTO hauptkategorien (id, titel) VALUES ('h1', 'Küche');
    INSERT INTO kategorien (id, titel, hauptkategorie_id) VALUES ('k1', 'Gas', 'h1');
    INSERT INTO ausruestungsgegenstaende (id, was, kategorie_id, mandant_id) VALUES ('e-a', 'Gasflasche A', 'k1', '${A}');
    INSERT INTO ausruestungsgegenstaende (id, was, kategorie_id, mandant_id) VALUES ('e-b', 'Gasflasche B', 'k1', '${B}');
    INSERT INTO urlaube (id, titel, startdatum, mandant_id) VALUES ('u-a', 'Urlaub A', '2026-06-01', '${A}');
  `)
})

function mandantVon(tabelle: string, id: string): string | undefined {
  return (raw.prepare(`SELECT mandant_id FROM ${tabelle} WHERE id = ?`).get(id) as { mandant_id: string } | undefined)
    ?.mandant_id
}

async function gas(mandantId: string) {
  const m = await activateVerbrauchMediumFromKatalog(db, mandantId, 'gas')
  if (!m) throw new Error('Gas nicht aktiviert')
  return m
}

describe('Verbrauch-Medien je Team', () => {
  it('beide Teams können denselben Katalog-Schlüssel aktivieren', async () => {
    const ga = await gas(A)
    const gb = await gas(B)
    expect(ga.id).not.toBe(gb.id)
    expect(mandantVon('verbrauch_medien', ga.id)).toBe(A)
    expect(mandantVon('verbrauch_medien', gb.id)).toBe(B)
    // Zweite Aktivierung im selben Team liefert das vorhandene Medium
    expect((await gas(A)).id).toBe(ga.id)
  })

  it('jedes Team sieht und ändert nur seine Medien', async () => {
    const ga = await gas(A)
    await createCustomVerbrauchMedium(db, B, { name: 'Wasser', einheit: 'l' })
    expect((await getVerbrauchMedien(db, A)).map((m) => m.name)).toEqual(['Gas'])
    expect((await getVerbrauchMedien(db, B)).map((m) => m.name)).toEqual(['Wasser'])
    expect(await updateVerbrauchMedium(db, B, ga.id, { name: 'gekapert' })).toBeNull()
    expect(await deleteVerbrauchMedium(db, B, ga.id)).toBe(false)
    expect((await getVerbrauchMedien(db, A))[0]?.name).toBe('Gas')
  })

  it('Zuordnungen nur mit Gegenständen des eigenen Teams', async () => {
    const ga = await gas(A)
    const links = await setVerbrauchMediumAusruestung(db, A, ga.id, ['e-a', 'e-b'])
    expect(links.map((l) => l.equipment_id)).toEqual(['e-a'])
    expect(await getVerbrauchMedienAusruestungLinks(db, B)).toEqual([])
    // Fremdes Team kann die Zuordnungen nicht ersetzen
    await setVerbrauchMediumAusruestung(db, B, ga.id, [])
    expect(await getVerbrauchMedienAusruestungLinks(db, A, ga.id)).toHaveLength(1)
  })
})

describe('Verbrauch-Messungen je Team', () => {
  it('Messung nutzt das Medium des eigenen Teams und ist fremd unsichtbar', async () => {
    await gas(A)
    // Team B hat Gas nicht aktiviert → keine Messung möglich
    expect(await createVerbrauchMessung(db, B, { typ: 'gas', wert_start: 11 })).toBeNull()

    const m = (await createVerbrauchMessung(db, A, { typ: 'gas', urlaub_id: 'u-a', wert_start: 11 }))!
    expect(mandantVon('verbrauch_messungen', m.id)).toBe(A)
    expect(await getVerbrauchMessung(db, B, m.id)).toBeNull()
    expect(await getVerbrauchMessungen(db, B)).toEqual([])
    expect(await getVerbrauchMessungenForReichweite(db, B, { sinceYmd: '2000-01-01' })).toEqual([])
    expect(await updateVerbrauchMessung(db, B, m.id, { wert_ende: 5 })).toBeNull()
    expect(await deleteVerbrauchMessung(db, B, m.id)).toBe(false)
    expect((await getVerbrauchMessungen(db, A)).map((x) => x.urlaub_titel)).toEqual(['Urlaub A'])
  })

  it('Auffüllungen erben das Team und sind fremd nicht erreichbar', async () => {
    await gas(A)
    const m = (await createVerbrauchMessung(db, A, { typ: 'gas', wert_start: 11 }))!
    expect(await createVerbrauchEreignis(db, B, { messung_id: m.id, menge: 5 })).toBeNull()
    const e = (await createVerbrauchEreignis(db, A, { messung_id: m.id, menge: 5 }))!
    expect(mandantVon('verbrauch_ereignisse', e.ereignis.id)).toBe(A)
    expect((await deleteVerbrauchEreignis(db, B, e.ereignis.id)).ok).toBe(false)
    expect((await getVerbrauchMessung(db, A, m.id))?.auffuellungen_summe).toBe(5)
  })

  it('offene Endstände: Medium-Name aus dem Team der Messung', async () => {
    await gas(A)
    await createCustomVerbrauchMedium(db, B, { name: 'Falsches Gas', einheit: 'kg' })
    raw.exec(`UPDATE verbrauch_medien SET schluessel = 'gas' WHERE mandant_id = '${B}'`)
    await createVerbrauchMessung(db, A, { typ: 'gas', urlaub_id: 'u-a', wert_start: 11 })
    expect((await getOpenVerbrauchEndstandMessungen(db, ['u-a'])).map((m) => m.medium_name)).toEqual(['Gas'])
  })

  it('Referenzen eines anderen Teams sind ungültig', async () => {
    expect(await verbrauchReferenzenImTeam(db, A, { urlaub_id: 'u-a', equipment_id: 'e-a' })).toBe(true)
    expect(await verbrauchReferenzenImTeam(db, B, { urlaub_id: 'u-a' })).toBe(false)
    expect(await verbrauchReferenzenImTeam(db, A, { equipment_id: 'e-b' })).toBe(false)
    expect(await verbrauchReferenzenImTeam(db, B, {})).toBe(true)
  })
})
