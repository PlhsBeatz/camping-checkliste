import type { DatabaseSync } from 'node:sqlite'
import { beforeEach, describe, expect, it } from 'vitest'
import { BESTAND_MANDANT_ID as A } from '@/lib/mandanten/bestand'
import { zaehleOffeneR2Umzuege, zieheR2DateienUm } from '@/lib/r2-umzug'
import { asD1, schemaDb } from './helpers/sqlite-d1'

/** Umzug der Bestandsdateien in den Team-Bereich (#407) */
const B = 'team-b'
let raw: DatabaseSync
let objekte: Map<string, { d: Uint8Array; ct?: string }>

const bucket = () => ({
  get: async (k: string) => {
    const o = objekte.get(k)
    return o ? { arrayBuffer: async () => o.d, httpMetadata: { contentType: o.ct } } : null
  },
  head: async (k: string) => (objekte.has(k) ? {} : null),
  put: async (k: string, d: ArrayBuffer | Uint8Array, opts?: { httpMetadata?: { contentType?: string } }) => {
    objekte.set(k, { d: d instanceof Uint8Array ? d : new Uint8Array(d), ct: opts?.httpMetadata?.contentType })
  },
  delete: async (k: string) => {
    objekte.delete(k)
  },
})

const wert = (sql: string) => (raw.prepare(sql).get() as Record<string, unknown> | undefined)?.v

beforeEach(() => {
  raw = schemaDb()
  raw.exec(`
    INSERT INTO mandanten (id, name) VALUES ('${B}', 'Team B');
    INSERT INTO campingplaetze (id, name, land, ort, platz_typ, mandant_id) VALUES ('p-a', 'Platz A', 'DE', 'Ort', 'Urlaubsplatz', '${A}'), ('p-b', 'Platz B', 'DE', 'Ort', 'Urlaubsplatz', '${B}');
    INSERT INTO campingplatz_fotos (id, campingplatz_id, source, r2_object_key, mandant_id) VALUES
      ('f1', 'p-a', 'upload', 'cp/p-a/f1.webp', '${A}'),
      ('f2', 'p-a', 'upload', 'cp/p-a/f2.webp', '${A}'),
      ('f3', 'p-a', 'upload', 'm/${A}/cp/p-a/f3.webp', '${A}'),
      ('f4', 'p-b', 'upload', 'cp/p-b/f4.webp', '${B}');
    INSERT INTO booking_import_pending (id, mandant_id, quelle, betreff, r2_object_key) VALUES
      ('m1', '${A}', 'mail', 'Buchung', 'booking-eml/m1.eml');
  `)
  objekte = new Map()
  for (const k of ['cp/p-a/f1.webp', 'booking-eml/m1.eml', 'm/' + A + '/cp/p-a/f3.webp', 'cp/p-b/f4.webp']) {
    objekte.set(k, { d: new TextEncoder().encode(k), ct: k.endsWith('.eml') ? 'message/rfc822' : 'image/webp' })
  }
})

describe('R2-Umzug', () => {
  it('zählt nur Altschlüssel des eigenen Teams', async () => {
    expect(await zaehleOffeneR2Umzuege(asD1(raw), A)).toBe(3)
    expect(await zaehleOffeneR2Umzuege(asD1(raw), B)).toBe(1)
  })

  it('kopiert, stellt Verweise um und löscht die Altdatei – Team B bleibt unberührt', async () => {
    const r = await zieheR2DateienUm(asD1(raw), bucket() as never, A)
    expect(r).toMatchObject({ umgezogen: 3, ohneDatei: 1, offen: 0, fehler: [] })
    expect(wert(`SELECT r2_object_key AS v FROM campingplatz_fotos WHERE id = 'f1'`)).toBe(`m/${A}/cp/p-a/f1.webp`)
    expect(wert(`SELECT r2_object_key AS v FROM booking_import_pending WHERE id = 'm1'`)).toBe(`m/${A}/booking-eml/m1.eml`)
    expect(objekte.get(`m/${A}/booking-eml/m1.eml`)?.ct).toBe('message/rfc822')
    expect(objekte.has('booking-eml/m1.eml')).toBe(false)
    expect(objekte.has('cp/p-a/f1.webp')).toBe(false)
    // f2 hatte keine Datei: nur der Verweis
    expect(wert(`SELECT r2_object_key AS v FROM campingplatz_fotos WHERE id = 'f2'`)).toBe(`m/${A}/cp/p-a/f2.webp`)
    // Team B
    expect(wert(`SELECT r2_object_key AS v FROM campingplatz_fotos WHERE id = 'f4'`)).toBe('cp/p-b/f4.webp')
    expect(objekte.has('cp/p-b/f4.webp')).toBe(true)
  })

  it('arbeitet in Stapeln und ist wiederholbar', async () => {
    const r1 = await zieheR2DateienUm(asD1(raw), bucket() as never, A, 2)
    expect(r1.umgezogen).toBe(2)
    expect(r1.offen).toBe(1)
    const r2 = await zieheR2DateienUm(asD1(raw), bucket() as never, A, 2)
    expect(r2).toMatchObject({ umgezogen: 1, offen: 0 })
    const r3 = await zieheR2DateienUm(asD1(raw), bucket() as never, A, 2)
    expect(r3).toMatchObject({ umgezogen: 0, offen: 0 })
  })

  it('lässt Dateien aus, die ein anderes Team mitnutzt', async () => {
    raw.exec(`UPDATE campingplatz_fotos SET r2_object_key = 'cp/p-a/f1.webp' WHERE id = 'f4'`)
    const r = await zieheR2DateienUm(asD1(raw), bucket() as never, A)
    expect(r.uebersprungen).toEqual(['cp/p-a/f1.webp'])
    expect(objekte.has('cp/p-a/f1.webp')).toBe(true)
    expect(wert(`SELECT r2_object_key AS v FROM campingplatz_fotos WHERE id = 'f1'`)).toBe('cp/p-a/f1.webp')
  })

  it('kopiert keine Plattformdateien ins Team (Sicherheitsreview #417)', async () => {
    const sicherung = 'backups/d1/camping-backup-2027-01-01T02-30-00Z.json'
    objekte.set(sicherung, { d: new Uint8Array([1]) })
    raw.exec(`UPDATE campingplatz_fotos SET r2_object_key = '${sicherung}' WHERE id = 'f1'`)
    const r = await zieheR2DateienUm(asD1(raw), bucket() as never, A)
    expect(r.uebersprungen).toContain(sicherung)
    expect(objekte.has(`m/${A}/${sicherung}`)).toBe(false)
    expect(objekte.has(sicherung)).toBe(true)
    expect(wert(`SELECT r2_object_key AS v FROM campingplatz_fotos WHERE id = 'f1'`)).toBe(sicherung)
  })
})
