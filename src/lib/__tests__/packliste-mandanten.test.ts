import type { DatabaseSync } from 'node:sqlite'
import type { D1Database } from '@cloudflare/workers-types'
import { beforeEach, describe, expect, it } from 'vitest'
import { createVacation } from '@/lib/db/vacations'
import {
  addPackingItem,
  addPackingItemsBatch,
  addTemporaryPackingItem,
  deletePackingItem,
  deletePackingItemsBatch,
  getPackingItems,
  getPackingItemsForHub,
  getPacklisteId,
  getPackstand,
  getVacationIdFromPackingItem,
  getVacationIdsFromPackingItems,
  setPauschalGruppenAssignment,
  togglePackingItemForGruppe,
  updatePackingItem,
  updatePackingItemsBatch,
} from '@/lib/db/packing'
import {
  isTemporaryPackingEintrag,
  removeMitreisenderFromPackingItem,
  restorePackingItemFromSnapshot,
  setMitreisenderAnzahl,
  togglePackingItemForMitreisender,
} from '@/lib/db/packing-mitreisende'
import { getPackStatus, setPackEntryPersonWeight, setPackEntryWeight } from '@/lib/db/pack-status'
import {
  clearXorIgnoreForPackliste,
  ignoreXorGroupForPackliste,
  listXorIgnoredGroupIds,
} from '@/lib/packing-alternatives'
import { BESTAND_MANDANT_ID as A } from '@/lib/mandanten/bestand'
import { computePackingProgress } from '@/lib/trip-readiness'
import { asD1, schemaDb } from './helpers/sqlite-d1'

/** Team-Trennung der Packliste (#403) gegen das echte Schema */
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
    INSERT INTO ausruestungsgegenstaende (id, was, kategorie_id, einzelgewicht) VALUES ('e1', 'Gasflasche', 'k1', 5);
    INSERT INTO ausruestungsgegenstaende (id, was, kategorie_id) VALUES ('e2', 'Kocher', 'k1');
    INSERT INTO mitreisenden_gruppe (id, name, mandant_id) VALUES ('g-a', 'Haushalt A', '${A}');
    INSERT INTO mitreisende (id, name, gruppe_id) VALUES ('m1', 'Anna', 'g-a');
  `)
})

function zeile(tabelle: string, where: string, ...args: string[]): Record<string, unknown> | undefined {
  return raw.prepare(`SELECT * FROM ${tabelle} WHERE ${where}`).get(...args) as
    | Record<string, unknown>
    | undefined
}

async function packliste(mandantId: string, titel: string) {
  const v = await createVacation(db, mandantId, {
    titel,
    startdatum: '2027-07-01',
    enddatum: '2027-07-14',
    reiseziel_name: 'See',
  })
  if (!v) throw new Error('Urlaub nicht angelegt')
  const packlisteId = await getPacklisteId(db, mandantId, v.id)
  if (!packlisteId) throw new Error('Packliste fehlt')
  return { vacationId: v.id, packlisteId }
}

describe('Packliste je Team', () => {
  it('Einträge erben das Team der Packliste; fremde Packlisten nehmen nichts an', async () => {
    const a = await packliste(A, 'Sommer A')
    const b = await packliste(B, 'Sommer B')

    // Packliste ist nur im eigenen Team auffindbar
    expect(await getPacklisteId(db, B, a.vacationId)).toBeNull()

    const id = await addPackingItem(db, A, a.packlisteId, 'e1', 1, null, null, [{ id: 'm1', anzahl: 2 }])
    expect(id).toBeTruthy()
    expect(zeile('packlisten_eintraege', 'id = ?', id!)?.mandant_id).toBe(A)
    expect(zeile('packlisten_eintrag_mitreisende', 'packlisten_eintrag_id = ?', id!)?.mandant_id).toBe(A)

    // Team B kann nicht in die Packliste von A schreiben
    expect(await addPackingItem(db, B, a.packlisteId, 'e2', 1)).toBeNull()
    expect(await addTemporaryPackingItem(db, B, a.packlisteId, 'Zelt', 'k1', 1)).toBeNull()
    const batch = await addPackingItemsBatch(db, B, a.packlisteId, [{ gegenstandId: 'e2' }])
    expect(batch.every((r) => !r.success)).toBe(true)
    expect(zeile('packlisten_eintraege', 'gegenstand_id = ?', 'e2')).toBeUndefined()

    // Lesen nur im eigenen Team
    expect(await getPackingItems(db, A, a.vacationId)).toHaveLength(1)
    expect(await getPackingItems(db, B, a.vacationId)).toHaveLength(0)
    expect(await getPackingItemsForHub(db, B, a.vacationId)).toHaveLength(0)
    expect(await getPackingItems(db, B, b.vacationId)).toHaveLength(0)
    expect(await getVacationIdFromPackingItem(db, A, id!)).toBe(a.vacationId)
    expect(await getVacationIdFromPackingItem(db, B, id!)).toBeNull()
    expect((await getVacationIdsFromPackingItems(db, B, [id!])).size).toBe(0)
  })

  it('Fremde Einträge lassen sich nicht ändern, abhaken oder löschen', async () => {
    const a = await packliste(A, 'Sommer A')
    const id = (await addPackingItem(db, A, a.packlisteId, 'e1', 1, null, null, ['m1']))!
    const temp = (await addTemporaryPackingItem(db, A, a.packlisteId, 'Zelt', 'k1', 1))!
    expect(zeile('packlisten_eintraege_temporaer', 'id = ?', temp)?.mandant_id).toBe(A)
    expect(await isTemporaryPackingEintrag(db, A, temp)).toBe(true)
    expect(await isTemporaryPackingEintrag(db, B, temp)).toBe(false)

    expect(await updatePackingItem(db, B, id, { gepackt: true })).toBe(false)
    expect(await updatePackingItem(db, B, temp, { was: 'Fremd' })).toBe(false)
    expect(await updatePackingItemsBatch(db, B, [id, temp], { anzahl: 9 })).toBe(0)
    expect(await togglePackingItemForMitreisender(db, B, id, 'm1', true)).toBe(false)
    expect(await setMitreisenderAnzahl(db, B, id, 'm1', 5)).toBe(false)
    expect(await setPackEntryWeight(db, B, id, 3, 'packlist')).toBe(false)
    expect(await setPackEntryWeight(db, B, temp, 3, 'packlist')).toBe(false)
    expect(await setPackEntryPersonWeight(db, B, id, 'm1', 3)).toBe(false)
    expect(await togglePackingItemForGruppe(db, B, id, 'g-a', true)).toBe(false)
    expect(
      await setPauschalGruppenAssignment(db, B, id, { pauschalGruppenModus: 'pro_gruppe' }, ['g-a'])
    ).toBe(false)
    expect(await removeMitreisenderFromPackingItem(db, B, id, 'm1')).toBe(false)
    expect(await deletePackingItem(db, B, id)).toBe(false)
    expect(await deletePackingItem(db, B, temp)).toBe(false)
    expect(await deletePackingItemsBatch(db, B, [id, temp])).toBe(0)

    const eintrag = zeile('packlisten_eintraege', 'id = ?', id)
    expect(eintrag?.gepackt).toBe(0)
    expect(eintrag?.anzahl).toBe(1)
    expect(eintrag?.einzelgewicht_override).toBeNull()
    expect(zeile('packlisten_eintrag_mitreisende', 'packlisten_eintrag_id = ?', id)?.gepackt).toBe(0)
    expect(zeile('packlisten_eintrag_gruppen', 'packlisten_eintrag_id = ?', id)).toBeUndefined()
    expect(zeile('packlisten_eintraege_temporaer', 'id = ?', temp)?.was).toBe('Zelt')

    // Das eigene Team darf
    expect(await togglePackingItemForMitreisender(db, A, id, 'm1', true)).toBe(true)
    expect(await togglePackingItemForGruppe(db, A, id, 'g-a', true)).toBe(true)
    expect(zeile('packlisten_eintrag_gruppen', 'packlisten_eintrag_id = ?', id)?.mandant_id).toBe(A)
    expect(await updatePackingItem(db, A, temp, { was: 'Großes Zelt' })).toBe(true)
    expect(await deletePackingItem(db, A, temp)).toBe(true)
    expect(await deletePackingItem(db, A, temp)).toBe(false)
  })

  it('Wiederherstellen nur in eine Packliste des eigenen Teams', async () => {
    const a = await packliste(A, 'Sommer A')
    const snapshot = {
      id: 'wieder-1',
      gegenstand_id: 'e1',
      anzahl: 1,
      mitreisende: [{ mitreisender_id: 'm1', mitreisender_name: 'Anna', gepackt: false }],
    }
    expect(await restorePackingItemFromSnapshot(db, B, a.packlisteId, snapshot)).toBe(false)
    expect(zeile('packlisten_eintraege', 'id = ?', 'wieder-1')).toBeUndefined()

    expect(await restorePackingItemFromSnapshot(db, A, a.packlisteId, snapshot)).toBe(true)
    expect(zeile('packlisten_eintraege', 'id = ?', 'wieder-1')?.mandant_id).toBe(A)
    expect(zeile('packlisten_eintrag_mitreisende', 'packlisten_eintrag_id = ?', 'wieder-1')?.mandant_id).toBe(A)
  })

  it('Pack-Status und „beides behalten“ sehen nur das eigene Team', async () => {
    const a = await packliste(A, 'Sommer A')
    await addPackingItem(db, A, a.packlisteId, 'e1', 1)

    expect(await getPackStatus(db, B, a.vacationId)).toBeNull()
    expect(await getPackStatus(db, A, a.vacationId)).not.toBeNull()

    raw.exec(`INSERT INTO ausruestung_alternativgruppen (id, titel) VALUES ('alt1', 'Gas oder Kocher')`)
    expect(await ignoreXorGroupForPackliste(db, B, a.packlisteId, 'alt1')).toBe(true)
    expect(await listXorIgnoredGroupIds(db, A, a.packlisteId)).toEqual([])
    expect(await ignoreXorGroupForPackliste(db, A, a.packlisteId, 'alt1')).toBe(true)
    expect(zeile('packliste_xor_ignoriert', 'gruppe_id = ?', 'alt1')?.mandant_id).toBe(A)
    expect(await listXorIgnoredGroupIds(db, B, a.packlisteId)).toEqual([])
    await clearXorIgnoreForPackliste(db, B, a.packlisteId, 'alt1')
    expect(await listXorIgnoredGroupIds(db, A, a.packlisteId)).toEqual(['alt1'])
  })
})

describe('getPackstand', () => {
  it('zählt genauso wie computePackingProgress über alle Einträge', async () => {
    const a = await packliste(A, 'Sommer A')
    const b = await packliste(B, 'Sommer B')
    const p = a.packlisteId
    raw.exec(`
      INSERT INTO mitreisenden_gruppe (id, name, mandant_id) VALUES ('g-2', 'Haushalt 2', '${A}');
      INSERT INTO mitreisende (id, name, gruppe_id) VALUES ('m2', 'Ben', 'g-2');
      INSERT INTO ausruestungsgegenstaende (id, was, kategorie_id, status, mitreisenden_typ, erst_abreisetag_gepackt) VALUES
        ('fest', 'Markise', 'k1', 'Fest Installiert', 'pauschal', 0),
        ('immer', 'Keile', 'k1', 'Immer gepackt', 'pauschal', 0),
        ('spaet', 'Kissen', 'k1', 'Normal', 'pauschal', 1),
        ('person', 'Jacke', 'k1', 'Normal', 'alle', 0),
        ('niemand', 'Schuhe', 'k1', 'Normal', 'ausgewaehlte', 0);
      INSERT INTO packlisten_eintraege (id, packliste_id, gegenstand_id, anzahl, gepackt, pauschal_gruppen_modus) VALUES
        ('i1', '${p}', 'e1', 1, 1, 'einmal'), ('i2', '${p}', 'e2', 1, 0, 'pro_gruppe'),
        ('i3', '${p}', 'fest', 1, 0, 'einmal'), ('i4', '${p}', 'immer', 1, 0, 'einmal'),
        ('i5', '${p}', 'spaet', 1, 0, NULL), ('i6', '${p}', 'person', 1, 0, 'einmal'),
        ('i7', '${p}', 'niemand', 1, 0, 'einmal');
      INSERT INTO packlisten_eintrag_gruppen (id, packlisten_eintrag_id, gruppe_id, gepackt) VALUES
        ('pg1', 'i2', 'g-a', 1), ('pg2', 'i2', 'g-2', 0);
      INSERT INTO packlisten_eintrag_mitreisende (packlisten_eintrag_id, mitreisender_id, gepackt) VALUES
        ('i6', 'm1', 1), ('i6', 'm2', 0);
      INSERT INTO packlisten_eintraege_temporaer (id, packliste_id, was, kategorie_id, anzahl, gepackt, pauschal_gruppen_modus) VALUES
        ('t1', '${p}', 'Kuchen', 'k1', 1, 1, 'einmal'), ('t2', '${p}', 'Buch', 'k1', 1, 0, 'einmal'),
        ('t3', '${p}', 'Spiel', 'k1', 1, 0, 'ausgewaehlte_gruppen');
      INSERT INTO packlisten_eintrag_mitreisende_temporaer (packlisten_eintrag_id, mitreisender_id, gepackt) VALUES
        ('t2', 'm1', 1), ('t2', 'm2', 0);
      INSERT INTO packlisten_eintrag_gruppen_temporaer (id, packlisten_eintrag_id, gruppe_id, gepackt) VALUES
        ('tg1', 't3', 'g-a', 1);
    `)
    const items = await getPackingItemsForHub(db, A, a.vacationId)
    for (const istAbreisetag of [false, true]) {
      const jetzt = new Date(istAbreisetag ? '2027-07-01T10:00:00Z' : '2027-06-01T10:00:00Z')
      const { packed, total, percent } = computePackingProgress(items, '2027-07-01', jetzt)
      expect(await getPackstand(db, A, a.vacationId, { istAbreisetag })).toEqual({ packed, total, percent })
      expect({ packed, total }).toEqual({ packed: 6, total: istAbreisetag ? 10 : 9 })
    }
    const leer = { packed: 0, total: 0, percent: 0 }
    expect(await getPackstand(db, B, a.vacationId, { istAbreisetag: true })).toEqual(leer)
    expect(await getPackstand(db, B, b.vacationId, { istAbreisetag: true })).toEqual(leer)
  })
})
