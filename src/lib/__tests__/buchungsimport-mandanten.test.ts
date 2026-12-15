import type { DatabaseSync } from 'node:sqlite'
import type { D1Database } from '@cloudflare/workers-types'
import { beforeEach, describe, expect, it } from 'vitest'
import {
  countPendingBookingImports,
  createBookingImportPending,
  dismissBookingImport,
  getBookingImportPending,
  listPendingBookingImports,
} from '@/lib/booking-db'
import { BESTAND_MANDANT_ID as A } from '@/lib/mandanten/bestand'
import { asD1, schemaDb } from './helpers/sqlite-d1'

/** Team-Trennung offener Buchungsimporte (#403) */
const B = 'team-b'
let raw: DatabaseSync
let db: D1Database

beforeEach(() => {
  raw = schemaDb()
  raw.exec(`INSERT INTO mandanten (id, name) VALUES ('${B}', 'Team B')`)
  db = asD1(raw)
})

describe('Buchungsimport je Team', () => {
  it('Team B sieht, zählt und verwirft keine Importe von Team A', async () => {
    const pending = await createBookingImportPending(db, A, {
      quelle: 'paste',
      betreff: 'Buchungsbestätigung',
      absender: 'info@platz.de',
      inhalt_text: 'Ihre Buchung vom 01.07.2027 bis 08.07.2027',
    })
    expect(pending).not.toBeNull()
    const id = pending!.id

    expect(await countPendingBookingImports(db, B)).toBe(0)
    expect(await listPendingBookingImports(db, B)).toEqual([])
    expect(await getBookingImportPending(db, B, id)).toBeNull()
    expect(await dismissBookingImport(db, B, id)).toBe(false)

    expect(await countPendingBookingImports(db, A)).toBe(1)
    expect((await listPendingBookingImports(db, A)).map((p) => p.id)).toEqual([id])
    expect((await getBookingImportPending(db, A, id))?.status).toBe('pending')

    expect(await dismissBookingImport(db, A, id)).toBe(true)
    expect(await countPendingBookingImports(db, A)).toBe(0)
  })

  it('neue Importe tragen das Team', async () => {
    const pending = await createBookingImportPending(db, B, { quelle: 'paste', inhalt_text: 'Text' })
    const row = raw.prepare('SELECT mandant_id FROM booking_import_pending WHERE id = ?').get(pending!.id) as {
      mandant_id: string
    }
    expect(row.mandant_id).toBe(B)
  })
})
