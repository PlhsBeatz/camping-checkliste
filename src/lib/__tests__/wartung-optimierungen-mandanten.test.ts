import type { DatabaseSync } from 'node:sqlite'
import type { D1Database } from '@cloudflare/workers-types'
import { beforeEach, describe, expect, it } from 'vitest'
import {
  addFaelligkeitHistorie,
  createFaelligkeit,
  createFaelligkeitVorlage,
  deleteFaelligkeit,
  deleteFaelligkeitHistorie,
  faelligkeitReferenzenImTeam,
  getFaelligkeit,
  getFaelligkeiten,
  getFaelligkeitHistorieView,
  getFaelligkeitVorlagen,
  listFaelligkeitenDueForWebhook,
  listUsersWithWartungPush,
  markFaelligkeitDueSent,
  updateFaelligkeit,
} from '@/lib/db/wartung'
import {
  createOptimierung,
  createOptimierungFoto,
  deleteOptimierung,
  getOptimierungById,
  getOptimierungen,
  recalculateOptimierungFaelligkeitenFuerUrlaub,
  reorderOptimierungen,
  updateOptimierung,
} from '@/lib/db/optimierungen'
import { BESTAND_MANDANT_ID as A } from '@/lib/mandanten/bestand'
import { asD1, schemaDb } from './helpers/sqlite-d1'

/** Team-Trennung von Wartung und Optimierungen (#403) gegen das echte Schema */
const B = 'team-b'
let raw: DatabaseSync
let db: D1Database

beforeEach(() => {
  raw = schemaDb()
  db = asD1(raw)
  raw.exec(`INSERT INTO mandanten (id, name) VALUES ('${B}', 'Zweites Team')`)
})

function mandantVon(tabelle: string, id: string): string | undefined {
  return (raw.prepare(`SELECT mandant_id FROM ${tabelle} WHERE id = ?`).get(id) as { mandant_id: string } | undefined)
    ?.mandant_id
}

async function faelligkeit(mandantId: string, name: string) {
  const f = await createFaelligkeit(db, mandantId, { name, typ: 'festes_datum', gueltig_bis: '2030-01-01' })
  if (!f) throw new Error('Fälligkeit nicht angelegt')
  return f
}

describe('Wartung je Team', () => {
  it('jedes Team sieht und ändert nur seine Fälligkeiten', async () => {
    const a = await faelligkeit(A, 'TÜV')
    await faelligkeit(B, 'Gasprüfung')
    expect(mandantVon('faelligkeiten', a.id)).toBe(A)
    expect((await getFaelligkeiten(db, A)).map((f) => f.name)).toEqual(['TÜV'])
    expect((await getFaelligkeiten(db, B)).map((f) => f.name)).toEqual(['Gasprüfung'])

    expect(await getFaelligkeit(db, B, a.id)).toBeNull()
    expect(await updateFaelligkeit(db, B, a.id, { name: 'gekapert' })).toBeNull()
    expect(await deleteFaelligkeit(db, B, a.id)).toBe(false)
    expect((await getFaelligkeit(db, A, a.id))?.name).toBe('TÜV')
  })

  it('Fahrzeug eines anderen Teams ist keine gültige Referenz', async () => {
    raw.exec(`INSERT INTO transportmittel (id, name, zul_gesamtgewicht, eigengewicht, mandant_id) VALUES ('t-a', 'Wohnwagen', 1500, 1100, '${A}')`)
    expect(await faelligkeitReferenzenImTeam(db, A, { transport_id: 't-a' })).toBe(true)
    expect(await faelligkeitReferenzenImTeam(db, B, { transport_id: 't-a' })).toBe(false)
    const b = await faelligkeit(B, 'Gasprüfung')
    expect(await updateFaelligkeit(db, B, b.id, { transport_id: 't-a' })).toBeNull()
  })

  it('Historie erbt das Team und ist fremd nicht erreichbar', async () => {
    const a = await faelligkeit(A, 'TÜV')
    expect(await addFaelligkeitHistorie(db, B, { faelligkeit_id: a.id, ereignis_typ: 'notiz' })).toBeNull()
    const eintrag = await addFaelligkeitHistorie(db, A, { faelligkeit_id: a.id, ereignis_typ: 'notiz', notiz: 'ok' })
    expect(eintrag).not.toBeNull()
    expect(mandantVon('faelligkeiten_historie', eintrag!.id)).toBe(A)
    expect(await getFaelligkeitHistorieView(db, B, a.id)).toBeNull()
    expect(await deleteFaelligkeitHistorie(db, B, eintrag!.id)).toBe(false)
    expect((await getFaelligkeitHistorieView(db, A, a.id))?.entries).toHaveLength(1)
  })

  it('Vorlagen je Team, Sortierung zählt je Team', async () => {
    const va = await createFaelligkeitVorlage(db, A, { name: 'Ölwechsel', typ: 'intervall' })
    const vb = await createFaelligkeitVorlage(db, B, { name: 'Reifen', typ: 'intervall' })
    expect(mandantVon('faelligkeit_vorlagen', va!.id)).toBe(A)
    expect((await getFaelligkeitVorlagen(db, A)).map((v) => v.name)).toEqual(['Ölwechsel'])
    expect((await getFaelligkeitVorlagen(db, B)).map((v) => v.name)).toEqual(['Reifen'])
    expect(vb!.sort_order).toBe(va!.sort_order)
  })

  it('Tageslauf liest, markiert und benachrichtigt je Team (#408)', async () => {
    const a = await faelligkeit(A, 'TÜV')
    const b = await faelligkeit(B, 'Gasprüfung')
    raw.exec(`UPDATE faelligkeiten SET naechste_faelligkeit = '2000-01-01'`)
    const heute = '2000-01-01'
    expect((await listFaelligkeitenDueForWebhook(db, A, heute)).map((f) => f.id)).toEqual([a.id])
    expect((await listFaelligkeitenDueForWebhook(db, B, heute)).map((f) => f.id)).toEqual([b.id])
    // Kalendertag des Teams zählt: am Vortag noch nicht fällig
    expect(await listFaelligkeitenDueForWebhook(db, A, '1999-12-31')).toEqual([])

    // Falsches Team: nichts markiert
    await markFaelligkeitDueSent(db, B, [a.id])
    expect((await listFaelligkeitenDueForWebhook(db, A, heute)).map((f) => f.id)).toEqual([a.id])
    await markFaelligkeitDueSent(db, A, [a.id])
    expect(await listFaelligkeitenDueForWebhook(db, A, heute)).toEqual([])
    expect((await listFaelligkeitenDueForWebhook(db, B, heute)).map((f) => f.id)).toEqual([b.id])

    raw.exec(`
      INSERT INTO users (id, email, password_hash, role, push_notifications_enabled) VALUES
        ('u-a', 'a@example.test', 'x', 'admin', 1), ('u-b', 'b@example.test', 'x', 'admin', 1);
      INSERT INTO mandant_mitglieder (user_id, mandant_id, rolle) VALUES ('u-a', '${A}', 'admin'), ('u-b', '${B}', 'admin')
        ON CONFLICT DO NOTHING;
      INSERT INTO push_subscriptions (id, user_id, endpoint, subscription_json) VALUES
        ('p-a', 'u-a', 'https://push.example.test/a', '{}'), ('p-b', 'u-b', 'https://push.example.test/b', '{}');
    `)
    expect(await listUsersWithWartungPush(db, A)).toEqual(['u-a'])
    expect(await listUsersWithWartungPush(db, B)).toEqual(['u-b'])
  })
})

describe('Optimierungen je Team', () => {
  it('jedes Team sieht und ändert nur seine Optimierungen', async () => {
    const a = (await createOptimierung(db, A, { titel: 'Markise', links: ['https://example.test/m'] }))!
    const b = (await createOptimierung(db, B, { titel: 'Solar' }))!
    expect(mandantVon('optimierungen', a)).toBe(A)
    expect(
      (raw.prepare('SELECT mandant_id FROM optimierungen_links WHERE optimierung_id = ?').get(a) as { mandant_id: string })
        .mandant_id
    ).toBe(A)

    expect((await getOptimierungen(db, A)).map((o) => o.titel)).toEqual(['Markise'])
    expect((await getOptimierungen(db, B)).map((o) => o.titel)).toEqual(['Solar'])
    expect(await getOptimierungById(db, B, a)).toBeNull()
    expect((await getOptimierungById(db, A, a))?.links).toHaveLength(1)

    expect(await updateOptimierung(db, B, a, { titel: 'gekapert' })).toBeNull()
    expect((await deleteOptimierung(db, B, a)).deleted).toBe(false)
    expect(await createOptimierungFoto(db, B, { optimierung_id: a })).toBeNull()

    // Sortierung übergeht fremde IDs
    await reorderOptimierungen(db, B, [a, b])
    expect((await getOptimierungById(db, A, a))?.reihenfolge).toBe(0)
    expect((await getOptimierungById(db, A, a))?.titel).toBe('Markise')
  })

  it('Fotos erben das Team und zählen je Optimierung', async () => {
    const a = (await createOptimierung(db, A, { titel: 'Markise' }))!
    const f1 = await createOptimierungFoto(db, A, { optimierung_id: a })
    const f2 = await createOptimierungFoto(db, A, { optimierung_id: a })
    expect(mandantVon('optimierungen_fotos', f1!.id)).toBe(A)
    expect([f1!.sort_index, f2!.sort_index]).toEqual([0, 1])
  })

  it('„Nächster Urlaub“ rechnet nur mit Urlauben des eigenen Teams', async () => {
    const a = (await createOptimierung(db, A, { titel: 'Markise', status: 'geplant', faelligkeit_modus: 'naechster_urlaub' }))!
    expect((await getOptimierungById(db, A, a))?.faellig_am).toBeNull()

    raw.exec(`INSERT INTO urlaube (id, titel, startdatum, mandant_id) VALUES ('u-b', 'Urlaub B', '2099-06-01', '${B}')`)
    await recalculateOptimierungFaelligkeitenFuerUrlaub(db, 'u-b')
    expect((await getOptimierungById(db, A, a))?.faellig_am).toBeNull()

    raw.exec(`INSERT INTO urlaube (id, titel, startdatum, mandant_id) VALUES ('u-a', 'Urlaub A', '2099-07-01', '${A}')`)
    await recalculateOptimierungFaelligkeitenFuerUrlaub(db, 'u-a')
    expect((await getOptimierungById(db, A, a))?.faellig_am).not.toBeNull()
  })
})
