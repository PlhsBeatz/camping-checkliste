import type { DatabaseSync } from 'node:sqlite'
import type { D1Database } from '@cloudflare/workers-types'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }))

import { entferneVerwaisteMailOriginale, mailOriginaleDesUrlaubs } from '@/lib/booking-mail-loeschen'
import { setCampingplaetzeForVacation } from '@/lib/db/campingplaetze'
import { deleteVacation } from '@/lib/db/vacations'
import { logger } from '@/lib/logger'
import { teamBucket } from '@/lib/r2-team'
import { asD1, schemaDb } from './helpers/sqlite-d1'

/** #201: Wird ein Aufenthalt gelöscht, verschwindet auch die Originaldatei – und nur sie */
const A = 'mandant_bestand'
const k = (name: string) => `m/${A}/booking-eml/${name}.eml`
let raw: DatabaseSync
let db: D1Database
let geloescht: string[]
const entferne = vi.fn(async (keys: string | string[]) => void geloescht.push(...[keys].flat()))
const ladeBucket = async () => teamBucket({ delete: entferne } as never, A)
const importKey = (id: string) =>
  (raw.prepare('SELECT r2_object_key AS k FROM booking_import_pending WHERE id = ?').get(id) as { k: string | null }).k

beforeEach(() => {
  vi.clearAllMocks()
  geloescht = []
  raw = schemaDb()
  raw.exec('PRAGMA foreign_keys = ON')
  db = asD1(raw)
  raw.exec(`INSERT INTO campingplaetze (id, name, land, ort, platz_typ, mandant_id) VALUES ('c1', 'Platz', 'Deutschland', 'Ort', 'Urlaubsplatz', '${A}');
    INSERT INTO urlaube (id, titel, startdatum, enddatum, mandant_id) VALUES ('v1', 'Eins', '2027-07-01', '2027-07-08', '${A}'), ('v2', 'Zwei', '2027-08-01', '2027-08-08', '${A}');
    INSERT INTO urlaub_campingplaetze (id, urlaub_id, campingplatz_id, mandant_id) VALUES ('s1', 'v1', 'c1', '${A}'), ('s2', 'v1', 'c1', '${A}'), ('s3', 'v2', 'c1', '${A}');
    INSERT INTO booking_import_pending (id, mandant_id, status, quelle, r2_object_key) VALUES
      ('p1', '${A}', 'confirmed', 'email_forward', '${k('alt')}'), ('p2', '${A}', 'confirmed', 'email_forward', '${k('neu')}');
    INSERT INTO urlaub_campingplatz_emails (id, stay_id, import_pending_id, r2_object_key, mandant_id) VALUES
      ('alt', 's1', 'p1', NULL, '${A}'), ('neu', 's2', 'p2', '${k('neu')}', '${A}'), ('text', 's1', NULL, NULL, '${A}')`)
})

const mitAufraeumen = async (urlaub: string, loesche: () => Promise<unknown>) => {
  const keys = await mailOriginaleDesUrlaubs(db, A, urlaub)
  await loesche()
  await entferneVerwaisteMailOriginale(db, ladeBucket, A, keys)
}

describe('Originale gelöschter Buchungsmails', () => {
  it('ein Aufenthalt entfernt: nur dessen Datei verschwindet', async () => {
    await mitAufraeumen('v1', () => setCampingplaetzeForVacation(db, A, 'v1', [{ id: 's2', campingplatz_id: 'c1' }]))
    expect(geloescht).toEqual([k('alt')])
    expect(importKey('p1')).toBeNull()
    expect(importKey('p2')).toBe(k('neu'))
  })

  it('Bearbeiten ohne gelöschten Aufenthalt entfernt nichts', async () => {
    await mitAufraeumen('v1', () =>
      setCampingplaetzeForVacation(db, A, 'v1', [{ id: 's1', campingplatz_id: 'c1' }, { id: 's2', campingplatz_id: 'c1' }])
    )
    expect(entferne).not.toHaveBeenCalled()
  })

  it('Urlaub gelöscht: alle Dateien seiner Aufenthalte', async () => {
    await mitAufraeumen('v1', () => deleteVacation(db, A, 'v1'))
    expect(geloescht.sort()).toEqual([k('alt'), k('neu')].sort())
  })

  it('behält Dateien, die eine andere Mail oder ein offener Import noch braucht', async () => {
    raw.exec(`INSERT INTO urlaub_campingplatz_emails (id, stay_id, r2_object_key, mandant_id) VALUES ('kopie', 's3', '${k('neu')}', '${A}');
      UPDATE booking_import_pending SET status = 'pending' WHERE id = 'p1'`)
    await mitAufraeumen('v1', () => deleteVacation(db, A, 'v1'))
    expect(entferne).not.toHaveBeenCalled()
  })

  it('rührt andere Dateien und andere Teams nicht an', async () => {
    raw.exec(`UPDATE urlaub_campingplatz_emails SET r2_object_key = 'm/${A}/cp/c1/foto.webp' WHERE id = 'alt';
      UPDATE urlaub_campingplatz_emails SET r2_object_key = 'm/team-b/booking-eml/x.eml' WHERE id = 'neu'`)
    expect(await mailOriginaleDesUrlaubs(db, A, 'v1')).toEqual([])
    expect(await mailOriginaleDesUrlaubs(db, 'team-b', 'v1')).toEqual([])
  })

  it('Speicherfehler: kein Abbruch, Verweis bleibt für später erhalten', async () => {
    entferne.mockRejectedValueOnce(new Error('R2 weg'))
    await expect(mitAufraeumen('v1', () => deleteVacation(db, A, 'v1'))).resolves.toBeUndefined()
    expect(importKey('p1')).toBe(k('alt'))
    expect(logger.error).toHaveBeenCalledOnce()
  })
})
