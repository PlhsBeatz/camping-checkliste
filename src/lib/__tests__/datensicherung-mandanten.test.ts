import type { DatabaseSync } from 'node:sqlite'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { BESTAND_MANDANT_ID as A } from '@/lib/mandanten/bestand'
import { asD1, schemaDb } from './helpers/sqlite-d1'

/** Datensicherung je Team (#407): Export, Import und R2-Dateien nur im aktiven Team */
const state = vi.hoisted(() => ({ db: null as unknown, bucket: null as unknown }))
vi.mock('@/lib/db/client', async () => {
  const { teamBucket } = await vi.importActual<typeof import('@/lib/r2-team')>('@/lib/r2-team')
  return {
    getDB: vi.fn(async () => state.db),
    getCampingPhotosR2: vi.fn(async () => state.bucket),
    getTeamR2: vi.fn(async (_env: unknown, m: string) => (state.bucket ? teamBucket(state.bucket as never, m) : null)),
  }
})
vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }))

import { COOKIE_NAME, createToken } from '@/lib/auth'
import { buildBackupBundle } from '@/lib/data-backup/export-bundle'
import { importBackupBundle } from '@/lib/data-backup/import-bundle'
import { BACKUP_FORMAT_VERSION, type BackupBundle } from '@/lib/data-backup/types'
import { GET as r2Lesen, PUT as r2Schreiben } from '@/app/api/admin/data-backup/r2/route'
import { GET as grundrissLesen } from '@/app/api/transport-vehicles/[id]/grundriss-image/route'

const B = 'team-b'
/** Tägliche Plattform-Sicherung (Schlüssel erratbar: Cron 02:30) */
const SICHERUNG = 'backups/d1/camping-backup-2027-01-01T02-30-00Z.json'
let raw: DatabaseSync
const objekte = new Map<string, Uint8Array>()

beforeAll(() => {
  process.env.JWT_SECRET = 'test-geheimnis-mit-mindestens-32-zeichen!!'
})

beforeEach(() => {
  raw = schemaDb()
  raw.exec(`
    INSERT INTO mandanten (id, name) VALUES ('${B}', 'Team B');
    INSERT INTO users (id, email, password_hash, role) VALUES ('u-a', 'a@example.test', 'hash-a', 'standard'), ('u-b', 'b@example.test', 'hash-b', 'standard');
    INSERT INTO mandant_mitglieder (user_id, mandant_id, rolle) VALUES ('u-a', '${A}', 'owner'), ('u-b', '${B}', 'owner');
    INSERT INTO hauptkategorien (id, titel, mandant_id) VALUES ('hk-a', 'Küche A', '${A}'), ('hk-b', 'Küche B', '${B}');
    INSERT INTO kategorien (id, titel, hauptkategorie_id, mandant_id) VALUES ('k-a', 'Geschirr A', 'hk-a', '${A}'), ('k-b', 'Geschirr B', 'hk-b', '${B}');
    INSERT INTO booking_import_pending (id, mandant_id, quelle, betreff, r2_object_key) VALUES
      ('p-a', '${A}', 'mail', 'Buchung A', 'm/mandant_bestand/booking-eml/p-a.eml'), ('p-b', '${B}', 'mail', 'Buchung B', 'm/team-b/booking-eml/p-b.eml');
  `)
  state.db = asD1(raw)
  objekte.clear()
  objekte.set('m/mandant_bestand/booking-eml/p-a.eml', new TextEncoder().encode('Mail A'))
  objekte.set('m/team-b/booking-eml/p-b.eml', new TextEncoder().encode('Mail B'))
  objekte.set('d1-backups/2027-01-01.json', new TextEncoder().encode('alle Passwort-Hashes'))
  objekte.set(SICHERUNG, new TextEncoder().encode('alle Passwort-Hashes'))
  objekte.set('m/mandant_bestand/cp/p1/f1.webp', new TextEncoder().encode('Foto A'))
  objekte.set('wwk/k1/grundriss-1.webp', new TextEncoder().encode('Katalog-Grundriss'))
  state.bucket = {
    get: vi.fn(async (k: string) => {
      const d = objekte.get(k)
      return d ? { body: d, size: d.byteLength, httpMetadata: {}, arrayBuffer: async () => d.buffer } : null
    }),
    put: vi.fn(async (k: string, d: Uint8Array) => {
      objekte.set(k, d)
    }),
  }
})

const db = () => asD1(raw)
const zeile = (sql: string) => raw.prepare(sql).get() as Record<string, unknown> | undefined

describe('Export', () => {
  it('nur Zeilen des Teams, keine Konten, Mitgliedschaften oder Teams', async () => {
    const { bundle } = await buildBackupBundle(db(), { mandantId: B }, { includeAuth: true })
    const alleZeilen = Object.values(bundle.data).flat()
    expect(alleZeilen.length).toBeGreaterThan(0)
    expect(alleZeilen.every((r) => r.mandant_id === B)).toBe(true)
    expect(bundle.data.users ?? []).toEqual([])
    expect(bundle.data.mandant_mitglieder ?? []).toEqual([])
    expect(bundle.data.mandanten ?? []).toEqual([])
    expect((bundle.data.hauptkategorien ?? []).map((r) => r.id)).toEqual(['hk-b'])
  })

  it('Plattform (Cron) sichert weiter alles inkl. Konten', async () => {
    const { bundle } = await buildBackupBundle(db(), 'plattform', { includeAuth: true })
    expect((bundle.data.users ?? []).map((r) => r.id).sort()).toEqual(['u-a', 'u-b'])
    expect((bundle.data.hauptkategorien ?? []).length).toBe(2)
  })
})

const datei = (data: BackupBundle['data']): BackupBundle => ({
  meta: { formatVersion: BACKUP_FORMAT_VERSION, exportedAt: '2027-01-01T00:00:00Z', domains: ['full'] },
  data,
})

describe('Import', () => {
  it('überschreibt keine Zeilen anderer Teams und keine Konten', async () => {
    const res = await importBackupBundle(
      db(),
      { mandantId: B },
      datei({
        users: [{ id: 'u-a', email: 'a@example.test', password_hash: 'gekapert', role: 'standard' }],
        mandant_mitglieder: [{ user_id: 'u-b', mandant_id: A, rolle: 'owner' }],
        hauptkategorien: [{ id: 'hk-a', titel: 'Übernommen', mandant_id: A }],
      }),
      { dryRun: false, mode: 'mergeById' }
    )
    expect(res.errors).toEqual([])
    expect(zeile("SELECT titel, mandant_id FROM hauptkategorien WHERE id = 'hk-a'")).toEqual({ titel: 'Küche A', mandant_id: A })
    expect(zeile("SELECT password_hash FROM users WHERE id = 'u-a'")).toEqual({ password_hash: 'hash-a' })
    expect(zeile(`SELECT 1 AS x FROM mandant_mitglieder WHERE user_id = 'u-b' AND mandant_id = '${A}'`)).toBeUndefined()
    expect(res.warnings.join(' ')).toMatch(/nicht übernommen/)
  })

  it('neue Zeilen landen im Team, auch wenn die Datei ein anderes nennt; Verweise auf fremde Daten werden übersprungen', async () => {
    const res = await importBackupBundle(
      db(),
      { mandantId: B },
      datei({
        hauptkategorien: [{ id: 'hk-neu', titel: 'Neu', mandant_id: A }],
        kategorien: [
          { id: 'k-neu', titel: 'Unter eigener', hauptkategorie_id: 'hk-neu', mandant_id: A },
          { id: 'k-fremd', titel: 'Unter fremder', hauptkategorie_id: 'hk-a', mandant_id: B },
        ],
      }),
      { dryRun: false, mode: 'mergeById' }
    )
    expect(res.errors).toEqual([])
    expect(zeile("SELECT mandant_id FROM hauptkategorien WHERE id = 'hk-neu'")).toEqual({ mandant_id: B })
    expect(zeile("SELECT mandant_id FROM kategorien WHERE id = 'k-neu'")).toEqual({ mandant_id: B })
    expect(zeile("SELECT 1 AS x FROM kategorien WHERE id = 'k-fremd'")).toBeUndefined()
    expect(res.warnings.join(' ')).toMatch(/verweisen auf Daten/)
  })

  it('Datei-Verweise und Dateien anderer Teams werden nicht übernommen', async () => {
    const res = await importBackupBundle(
      db(),
      { mandantId: B },
      datei({
        booking_import_pending: [
          { id: 'p-neu', mandant_id: B, quelle: 'mail', betreff: 'Fremde Mail', r2_object_key: 'm/mandant_bestand/booking-eml/p-a.eml' },
          { id: 'p-b', mandant_id: B, quelle: 'mail', betreff: 'Buchung B', r2_object_key: 'm/team-b/booking-eml/p-b.eml' },
        ],
      }),
      {
        dryRun: false,
        mode: 'mergeById',
        r2Bucket: state.bucket as never,
        r2FilesFromZip: new Map([
          ['m/mandant_bestand/booking-eml/p-a.eml', new TextEncoder().encode('überschrieben')],
          ['m/team-b/booking-eml/p-b.eml', new TextEncoder().encode('Mail B neu')],
          ['d1-backups/2027-01-01.json', new TextEncoder().encode('überschrieben')],
        ]),
      }
    )
    expect(res.errors).toEqual([])
    expect(zeile("SELECT r2_object_key FROM booking_import_pending WHERE id = 'p-neu'")).toEqual({ r2_object_key: null })
    expect(new TextDecoder().decode(objekte.get('m/mandant_bestand/booking-eml/p-a.eml'))).toBe('Mail A')
    expect(new TextDecoder().decode(objekte.get('d1-backups/2027-01-01.json'))).toBe('alle Passwort-Hashes')
    expect(new TextDecoder().decode(objekte.get('m/team-b/booking-eml/p-b.eml'))).toBe('Mail B neu')
  })

  it('alte Sicherung ohne Team-Präfix: Verweise und Dateien landen im Bereich des Teams (#407)', async () => {
    const res = await importBackupBundle(
      db(),
      { mandantId: B },
      datei({
        booking_import_pending: [
          { id: 'p-alt', mandant_id: A, quelle: 'mail', betreff: 'Alt', r2_object_key: 'booking-eml/p-alt.eml' },
        ],
      }),
      {
        dryRun: false,
        mode: 'mergeById',
        r2Bucket: state.bucket as never,
        r2FilesFromZip: new Map([['booking-eml/p-alt.eml', new TextEncoder().encode('Alte Mail')]]),
      }
    )
    expect(res.errors).toEqual([])
    expect(zeile("SELECT r2_object_key AS k FROM booking_import_pending WHERE id = 'p-alt'")).toEqual({
      k: 'm/team-b/booking-eml/p-alt.eml',
    })
    expect(new TextDecoder().decode(objekte.get('m/team-b/booking-eml/p-alt.eml'))).toBe('Alte Mail')
    expect(objekte.has('booking-eml/p-alt.eml')).toBe(false)
  })
})

describe('R2-Route', () => {
  const anfrage = async (key: string, method = 'GET', body?: string) =>
    new NextRequest(`https://x.test/api/admin/data-backup/r2?key=${encodeURIComponent(key)}`, {
      method,
      body,
      headers: {
        cookie: `${COOKIE_NAME}=${await createToken({ id: 'u-b', email: 'b@example.test', mandantId: B }, 0)}`,
      },
    })
  const ctx = { params: Promise.resolve({}) }

  it('liest nur Dateien des eigenen Teams', async () => {
    expect((await r2Lesen(await anfrage('m/team-b/booking-eml/p-b.eml'), ctx)).status).toBe(200)
    expect((await r2Lesen(await anfrage('m/mandant_bestand/booking-eml/p-a.eml'), ctx)).status).toBe(404)
    expect((await r2Lesen(await anfrage('d1-backups/2027-01-01.json'), ctx)).status).toBe(404)
  })

  it('schreibt nur Dateien des eigenen Teams', async () => {
    expect((await r2Schreiben(await anfrage('m/mandant_bestand/booking-eml/p-a.eml', 'PUT', 'x'), ctx)).status).toBe(409)
    expect(new TextDecoder().decode(objekte.get('m/mandant_bestand/booking-eml/p-a.eml'))).toBe('Mail A')
    expect((await r2Schreiben(await anfrage('m/team-b/booking-eml/p-b.eml', 'PUT', 'neu'), ctx)).status).toBe(200)
    // Schlüssel aus einem ZIP von vor dem Umzug: Datei landet unter dem Team-Schlüssel
    expect((await r2Schreiben(await anfrage('booking-eml/p-b.eml', 'PUT', 'alt'), ctx)).status).toBe(200)
    expect(new TextDecoder().decode(objekte.get('m/team-b/booking-eml/p-b.eml'))).toBe('alt')
    expect(objekte.has('booking-eml/p-b.eml')).toBe(false)
  })
})

/** Präparierter Import (Sicherheitsreview #417): Verweise auf Plattformdateien und Dateien anderer Teams */
describe('Präparierte Datei-Verweise', () => {
  const sitzung = async () => ({
    cookie: `${COOKIE_NAME}=${await createToken({ id: 'u-b', email: 'b@example.test', mandantId: B }, 0)}`,
  })
  const fahrzeug = (id: string, name: string, key: string) => ({
    id,
    name,
    zul_gesamtgewicht: 1,
    eigengewicht: 1,
    grundriss_bild_r2_key: key,
  })

  it('Import leert Verweise auf Plattformdateien und fremde Team-Dateien, Katalog-Grundrisse bleiben', async () => {
    const res = await importBackupBundle(
      db(),
      { mandantId: B },
      datei({
        booking_import_pending: [
          { id: 'p-sich', mandant_id: B, quelle: 'mail', betreff: 'x', r2_object_key: SICHERUNG },
          { id: 'p-wwk', mandant_id: B, quelle: 'mail', betreff: 'x', r2_object_key: 'wwk/k1/grundriss-1.webp' },
          { id: 'p-fremd', mandant_id: B, quelle: 'mail', betreff: 'x', r2_object_key: 'm/mandant_bestand/cp/p1/f1.webp' },
        ],
        transportmittel: [
          fahrzeug('t-sich', 'Sicherung', SICHERUNG),
          fahrzeug('t-fremd', 'Fremd', 'm/mandant_bestand/cp/p1/f1.webp'),
          fahrzeug('t-kat', 'Katalog', 'wwk/k1/grundriss-1.webp'),
        ],
      }),
      {
        dryRun: false,
        mode: 'mergeById',
        r2Bucket: state.bucket as never,
        r2FilesFromZip: new Map([
          [SICHERUNG, new TextEncoder().encode('überschrieben')],
          ['wwk/k1/grundriss-1.webp', new TextEncoder().encode('überschrieben')],
        ]),
      }
    )
    expect(res.errors).toEqual([])
    for (const id of ['p-sich', 'p-wwk', 'p-fremd']) {
      expect(zeile(`SELECT r2_object_key FROM booking_import_pending WHERE id = '${id}'`)).toEqual({ r2_object_key: null })
    }
    const grundriss = (id: string) => zeile(`SELECT grundriss_bild_r2_key AS k FROM transportmittel WHERE id = '${id}'`)
    expect(grundriss('t-sich')).toEqual({ k: null })
    expect(grundriss('t-fremd')).toEqual({ k: null })
    expect(grundriss('t-kat')).toEqual({ k: 'wwk/k1/grundriss-1.webp' })
    // Dateien aus dem ZIP überschreiben weder die Sicherung noch den Katalog
    expect(new TextDecoder().decode(objekte.get(SICHERUNG))).toBe('alle Passwort-Hashes')
    expect(new TextDecoder().decode(objekte.get('wwk/k1/grundriss-1.webp'))).toBe('Katalog-Grundriss')
  })

  it('auch ältere Datensätze mit solchen Verweisen liefern keine fremden Dateien aus', async () => {
    raw.exec(`
      INSERT INTO booking_import_pending (id, mandant_id, quelle, betreff, r2_object_key) VALUES ('p-alt', '${B}', 'mail', 'x', '${SICHERUNG}');
      INSERT INTO transportmittel (id, name, zul_gesamtgewicht, eigengewicht, mandant_id, grundriss_bild_r2_key) VALUES
        ('t-alt', 'Alt', 1, 1, '${B}', '${SICHERUNG}'),
        ('t-alt-fremd', 'Alt fremd', 1, 1, '${B}', 'm/mandant_bestand/cp/p1/f1.webp'),
        ('t-alt-kat', 'Alt Katalog', 1, 1, '${B}', 'wwk/k1/grundriss-1.webp');
    `)
    const r2 = await r2Lesen(
      new NextRequest(`https://x.test/api/admin/data-backup/r2?key=${encodeURIComponent(SICHERUNG)}`, {
        headers: await sitzung(),
      }),
      { params: Promise.resolve({}) }
    )
    expect(r2.status).toBe(404)

    const grundrissStatus = async (id: string) =>
      (
        await grundrissLesen(
          new NextRequest(`https://x.test/api/transport-vehicles/${id}/grundriss-image`, { headers: await sitzung() }),
          { params: Promise.resolve({ id }) }
        )
      ).status
    expect(await grundrissStatus('t-alt')).toBe(404)
    expect(await grundrissStatus('t-alt-fremd')).toBe(404)
    expect(await grundrissStatus('t-alt-kat')).toBe(200)

    const { r2PhotoFiles } = await buildBackupBundle(db(), { mandantId: B }, { includeR2Photos: true }, {
      r2Bucket: state.bucket as never,
    })
    expect((r2PhotoFiles ?? []).map((f) => f.key)).not.toContain(SICHERUNG)
  })
})
