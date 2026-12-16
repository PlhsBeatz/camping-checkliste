import type { DatabaseSync } from 'node:sqlite'
import type { D1Database } from '@cloudflare/workers-types'
import { beforeEach, describe, expect, it } from 'vitest'
import {
  countOpenSmartSuggestions,
  getSmartSuggestionById,
  listSmartSuggestions,
  setSmartSuggestionStatus,
  snoozeSmartSuggestion,
  upsertSmartSuggestion,
} from '@/lib/smart-suggestions'
import {
  computePackingPatternSnapshot,
  getPackingPatternSnapshot,
  refreshPackingPatternsAndSuggestions,
  vacationPacklisteHasItems,
} from '@/lib/packing-patterns'
import { BESTAND_MANDANT_ID as A } from '@/lib/mandanten/bestand'
import { asD1, schemaDb } from './helpers/sqlite-d1'

/** Team-Trennung von Smart-Vorschlägen und Packmustern (#403) */
const B = 'team-b'
let raw: DatabaseSync
let db: D1Database

beforeEach(() => {
  raw = schemaDb()
  raw.exec(`INSERT INTO mandanten (id, name) VALUES ('${B}', 'Team B')`)
  db = asD1(raw)
})

const platzplan = (fingerprint: string) => ({
  kind: 'platzplan' as const,
  fingerprint,
  titel: 'Platzplan für Seeblick',
  payload: { url: 'https://platz.test/plan.pdf' },
  kontext_typ: 'campingplatz',
  kontext_id: 'cp-1',
})

describe('Smart-Vorschläge je Team', () => {
  it('Team B sieht, zählt und ändert keine Vorschläge von Team A', async () => {
    const s = await upsertSmartSuggestion(db, A, platzplan('platzplan:cp-1'))
    expect(s).not.toBeNull()

    expect(await listSmartSuggestions(db, B, { status: 'open' })).toEqual([])
    expect(await countOpenSmartSuggestions(db, B)).toBe(0)
    expect(await getSmartSuggestionById(db, B, s!.id)).toBeNull()
    expect(await setSmartSuggestionStatus(db, B, s!.id, 'dismissed')).toBeNull()
    expect(await snoozeSmartSuggestion(db, B, s!.id, 7)).toBeNull()

    expect((await getSmartSuggestionById(db, A, s!.id))?.status).toBe('pending')
    expect(await countOpenSmartSuggestions(db, A)).toBe(1)
    expect((await listSmartSuggestions(db, A, { status: 'open' })).map((x) => x.id)).toEqual([s!.id])
  })

  it('gleicher Fingerprint in zwei Teams: getrennte Vorschläge, Verwerfen in A lässt B offen', async () => {
    const a = await upsertSmartSuggestion(db, A, platzplan('platzplan:gleich'))
    const b = await upsertSmartSuggestion(db, B, platzplan('platzplan:gleich'))
    expect(a!.id).not.toBe(b!.id)

    await setSmartSuggestionStatus(db, A, a!.id, 'dismissed')
    // Upsert in A bleibt verworfen, in B weiter offen
    expect((await upsertSmartSuggestion(db, A, platzplan('platzplan:gleich')))?.status).toBe('dismissed')
    expect((await upsertSmartSuggestion(db, B, platzplan('platzplan:gleich')))?.status).toBe('pending')
    expect(raw.prepare('SELECT mandant_id AS m FROM smart_vorschlaege ORDER BY m').all()).toEqual([
      { m: A },
      { m: B },
    ])
  })
})

/** Zwei Teams mit je zwei vergangenen Reisen (Gegenstand in beiden) und einem künftigen Urlaub */
function zweiTeamsMitHistorie(): void {
  raw.exec(`
    INSERT INTO urlaube (id, titel, startdatum, enddatum, reiseziel_name, mandant_id) VALUES
      ('vA1', 'A1', '2026-07-01', '2026-07-10', 'See', '${A}'),
      ('vA2', 'A2', '2026-08-01', '2026-08-10', 'See', '${A}'),
      ('vB1', 'B1', '2026-07-01', '2026-07-10', 'Berg', '${B}'),
      ('vB2', 'B2', '2026-08-01', '2026-08-10', 'Berg', '${B}');
    INSERT INTO packlisten (id, urlaub_id, mandant_id) VALUES
      ('pA1', 'vA1', '${A}'), ('pA2', 'vA2', '${A}'), ('pB1', 'vB1', '${B}'), ('pB2', 'vB2', '${B}');
  `)
  raw.exec(`
    INSERT INTO hauptkategorien (id, titel, mandant_id) VALUES ('hk-a', 'Küche', '${A}'), ('hk-b', 'Küche', '${B}');
    INSERT INTO kategorien (id, titel, hauptkategorie_id, mandant_id) VALUES
      ('kat-a', 'Geräte', 'hk-a', '${A}'), ('kat-b', 'Geräte', 'hk-b', '${B}');
    INSERT INTO ausruestungsgegenstaende (id, was, kategorie_id, status, is_standard, mandant_id) VALUES
      ('gA', 'Kaffeemaschine', 'kat-a', 'Normal', 0, '${A}'),
      ('gB', 'Wanderstöcke', 'kat-b', 'Normal', 0, '${B}');
    INSERT INTO packlisten_eintraege (id, packliste_id, gegenstand_id, anzahl, gepackt, mandant_id) VALUES
      ('eA1', 'pA1', 'gA', 1, 1, '${A}'), ('eA2', 'pA2', 'gA', 1, 1, '${A}'),
      ('eB1', 'pB1', 'gB', 1, 1, '${B}'), ('eB2', 'pB2', 'gB', 1, 1, '${B}');
  `)
}

describe('Packmuster je Team', () => {
  it('Muster nur aus den Packlisten des Teams; jedes Team hat seinen eigenen Stand', async () => {
    zweiTeamsMitHistorie()


    const snapA = await computePackingPatternSnapshot(db, A)
    const snapB = await computePackingPatternSnapshot(db, B)
    const ids = (s: typeof snapA) => s.frequent_adds.map((x) => x.gegenstand_id)
    expect(ids(snapA)).toEqual(['gA'])
    expect(ids(snapB)).toEqual(['gB'])
    expect(ids((await getPackingPatternSnapshot(db, A))!)).toEqual(['gA'])
    expect(ids((await getPackingPatternSnapshot(db, B))!)).toEqual(['gB'])
    expect(await getPackingPatternSnapshot(db, 'team-c')).toBeNull()
  })
})

describe('Vorschläge aus Packmustern je Team', () => {
  it('Cron legt „Oft mitgenommen“ je Team nur mit eigenen Gegenständen an; fremder Urlaub zählt nicht', async () => {
    zweiTeamsMitHistorie()
    // Künftige Urlaube mit schon begonnener Packliste (sonst keine packing_add-Vorschläge)
    raw.exec(`
      INSERT INTO ausruestungsgegenstaende (id, was, kategorie_id, status, is_standard, mandant_id) VALUES
        ('gA2', 'Stuhl', 'kat-a', 'Normal', 0, '${A}'), ('gB2', 'Tisch', 'kat-b', 'Normal', 0, '${B}');
      INSERT INTO urlaube (id, titel, startdatum, enddatum, reiseziel_name, mandant_id) VALUES
        ('vA3', 'A3', '2099-07-01', '2099-07-10', 'See', '${A}'),
        ('vB3', 'B3', '2099-07-01', '2099-07-10', 'Berg', '${B}');
      INSERT INTO packlisten (id, urlaub_id, mandant_id) VALUES ('pA3', 'vA3', '${A}'), ('pB3', 'vB3', '${B}');
      INSERT INTO packlisten_eintraege (id, packliste_id, gegenstand_id, anzahl, gepackt, mandant_id) VALUES
        ('eA3', 'pA3', 'gA2', 1, 0, '${A}'), ('eB3', 'pB3', 'gB2', 1, 0, '${B}');
    `)
    expect(await vacationPacklisteHasItems(db, A, 'vA3')).toBe(true)
    expect(await vacationPacklisteHasItems(db, B, 'vA3')).toBe(false)

    await refreshPackingPatternsAndSuggestions(db)

    const adds = (team: string) =>
      raw
        .prepare(`SELECT kontext_id AS k, json_extract(payload_json, '$.gegenstand_id') AS g FROM smart_vorschlaege
                  WHERE kind = 'packing_add' AND mandant_id = ?`)
        .all(team)
    expect(adds(A)).toEqual([{ k: 'vA3', g: 'gA' }])
    expect(adds(B)).toEqual([{ k: 'vB3', g: 'gB' }])
  })
})

