import type { DatabaseSync } from 'node:sqlite'
import type { D1Database } from '@cloudflare/workers-types'
import { beforeEach, describe, expect, it } from 'vitest'
import {
  createCheckliste,
  createChecklisteEintrag,
  createChecklisteKategorie,
  deleteCheckliste,
  deleteChecklisteEintrag,
  getChecklisteById,
  getChecklistenFullTree,
  getChecklistenHubSummaries,
  reorderChecklisteEintraege,
  reorderChecklisten,
  resetChecklisteErledigt,
  setChecklisteEintragErledigt,
  updateCheckliste,
  updateChecklisteKategorie,
} from '@/lib/db/checklisten'
import { BESTAND_MANDANT_ID as A } from '@/lib/mandanten/bestand'
import { asD1, schemaDb } from './helpers/sqlite-d1'

/** Team-Trennung der Checklisten (#403) gegen das echte Schema */
const B = 'team-b'
let raw: DatabaseSync
let db: D1Database
let liste: string
let kategorie: string
let eintrag: string

beforeEach(async () => {
  raw = schemaDb()
  db = asD1(raw)
  raw.exec(`INSERT INTO mandanten (id, name) VALUES ('${B}', 'Zweites Team')`)
  liste = (await createCheckliste(db, A, 'Abfahrt'))!
  kategorie = (await createChecklisteKategorie(db, A, liste, 'Außen'))!
  eintrag = (await createChecklisteEintrag(db, A, liste, kategorie, 'Stützen hoch'))!
})

function mandantVon(tabelle: string, id: string): string | undefined {
  return (raw.prepare(`SELECT mandant_id FROM ${tabelle} WHERE id = ?`).get(id) as { mandant_id: string } | undefined)
    ?.mandant_id
}

describe('Checklisten je Team', () => {
  it('neue Zeilen tragen das Team – auch Kategorien und Einträge', () => {
    expect(mandantVon('checklisten', liste)).toBe(A)
    expect(mandantVon('checklisten_kategorien', kategorie)).toBe(A)
    expect(mandantVon('checklisten_eintraege', eintrag)).toBe(A)
  })

  it('jedes Team sieht nur seine Checklisten', async () => {
    await createCheckliste(db, B, 'Einwintern')
    expect((await getChecklistenFullTree(db, A)).map((c) => c.titel)).toEqual(['Abfahrt'])
    expect((await getChecklistenFullTree(db, B)).map((c) => c.titel)).toEqual(['Einwintern'])
    expect((await getChecklistenHubSummaries(db, B)).map((c) => c.titel)).toEqual(['Einwintern'])
    expect(await getChecklisteById(db, B, liste)).toBeNull()
    expect((await getChecklisteById(db, A, liste))?.kategorien[0]?.eintraege).toHaveLength(1)
  })

  it('Reihenfolge zählt je Team', async () => {
    const b1 = await createCheckliste(db, B, 'Einwintern')
    expect((await getChecklistenFullTree(db, B)).find((c) => c.id === b1)?.reihenfolge).toBe(0)
  })

  it('fremdes Team kann nichts ändern, anlegen oder löschen', async () => {
    expect(await updateCheckliste(db, B, liste, { titel: 'Gekapert' })).toBe(false)
    expect(await createChecklisteKategorie(db, B, liste, 'Fremd')).toBeNull()
    expect(await createChecklisteEintrag(db, B, liste, kategorie, 'Fremd')).toBeNull()
    expect(await updateChecklisteKategorie(db, B, liste, kategorie, { titel: 'Fremd' })).toBe(false)
    expect(await setChecklisteEintragErledigt(db, B, liste, eintrag, true)).toBe(false)
    expect(await resetChecklisteErledigt(db, B, liste)).toBe(false)
    expect(await reorderChecklisteEintraege(db, B, liste, [{ id: eintrag, kategorie_id: kategorie, reihenfolge: 3 }])).toBe(
      false
    )
    expect(await deleteChecklisteEintrag(db, B, liste, eintrag)).toBe(false)
    expect(await deleteCheckliste(db, B, liste)).toBe(false)

    await reorderChecklisten(db, B, [liste])
    const unveraendert = await getChecklisteById(db, A, liste)
    expect(unveraendert).toMatchObject({ titel: 'Abfahrt', reihenfolge: 0 })
    expect(unveraendert?.kategorien[0]).toMatchObject({ titel: 'Außen' })
    expect(unveraendert?.kategorien[0]?.eintraege[0]).toMatchObject({ erledigt: false, reihenfolge: 0 })
  })

  it('eigenes Team: abhaken, verschieben, zurücksetzen, löschen', async () => {
    const k2 = (await createChecklisteKategorie(db, A, liste, 'Innen'))!
    expect(await setChecklisteEintragErledigt(db, A, liste, eintrag, true)).toBe(true)
    expect(await reorderChecklisteEintraege(db, A, liste, [{ id: eintrag, kategorie_id: k2, reihenfolge: 0 }])).toBe(true)
    expect((await getChecklisteById(db, A, liste))?.kategorien.find((k) => k.id === k2)?.eintraege[0]).toMatchObject({
      id: eintrag,
      erledigt: true,
    })
    expect(await resetChecklisteErledigt(db, A, liste)).toBe(true)
    expect(await deleteCheckliste(db, A, liste)).toBe(true)
    expect(raw.prepare('SELECT COUNT(*) AS n FROM checklisten_eintraege').get()).toEqual({ n: 0 })
  })

  it('Eintrag nur in eine Kategorie derselben Checkliste', async () => {
    const andere = (await createCheckliste(db, A, 'Ankunft'))!
    const fremdKat = (await createChecklisteKategorie(db, A, andere, 'Strom'))!
    expect(await createChecklisteEintrag(db, A, liste, fremdKat, 'falsch')).toBeNull()
  })
})
