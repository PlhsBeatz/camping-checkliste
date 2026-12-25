import type { DatabaseSync } from 'node:sqlite'
import type { D1Database } from '@cloudflare/workers-types'
import { beforeEach, describe, expect, it, vi } from 'vitest'

/** #201: Beim Empfang zuerst Original und Eintrag sichern, dann auswerten */
const auswertung = vi.hoisted(() => ({ fehler: false, vorher: () => {} }))
vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }))
vi.mock('@/lib/booking-email-extract', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/lib/booking-email-extract')>()
  return {
    ...original,
    extractEmailBodies: vi.fn(async (...args: Parameters<typeof original.extractEmailBodies>) => {
      auswertung.vorher()
      if (auswertung.fehler) throw new Error('CPU-Limit')
      return original.extractEmailBodies(...args)
    }),
  }
})

import { ingestBookingEmail } from '@/lib/booking-email-ingest'
import { BOOKING_EML_MAX_R2_BYTES } from '@/lib/booking-email-extract'
import { logger } from '@/lib/logger'
import { asD1, schemaDb } from './helpers/sqlite-d1'

const TEAM = 'mandant_bestand'
let raw: DatabaseSync
let db: D1Database
let objekte: Map<string, number>
let bucket: { put: ReturnType<typeof vi.fn>; delete: ReturnType<typeof vi.fn> }

const TEXT = 'Ihre Buchung vom 01.07.2027 bis 08.07.2027, Buchungsnummer: AB12345'
const mail = (inhalt: BodyInit = `Subject: Buchung\r\nContent-Type: text/plain; charset=utf-8\r\n\r\n${TEXT}`) =>
  ({
    from: 'inhaber@example.org',
    to: 'buchung@example.org',
    headers: new Headers({ from: 'inhaber@example.org', subject: 'Buchung', 'message-id': '<m1@example.org>' }),
    raw: new Response(inhalt).body,
  }) as unknown as ForwardableEmailMessage

const empfange = (nachricht = mail()) => ingestBookingEmail(nachricht, { DB: db, CAMPING_PHOTOS: bucket as unknown as R2Bucket })
const zeilen = () => raw.prepare('SELECT * FROM booking_import_pending').all() as Record<string, string | null>[]

beforeEach(() => {
  vi.clearAllMocks()
  raw = schemaDb()
  raw.exec(`INSERT INTO users (id, email, password_hash, role) VALUES ('u1', 'inhaber@example.org', 'x', 'admin');
    INSERT INTO mandant_mitglieder (user_id, mandant_id, rolle) VALUES ('u1', '${TEAM}', 'owner')`)
  db = asD1(raw)
  objekte = new Map()
  bucket = {
    put: vi.fn(async (key: string, daten: ArrayBuffer) => void objekte.set(key, daten.byteLength)),
    delete: vi.fn(async (key: string) => void objekte.delete(key)),
  }
  auswertung.fehler = false
  auswertung.vorher = () => {}
})

describe('Empfang einer Buchungsmail', () => {
  it('Original und Eintrag stehen schon vor der Auswertung', async () => {
    let vorher: Record<string, string | null>[] = []
    auswertung.vorher = () => {
      vorher = zeilen()
      expect(objekte.size).toBe(1)
    }
    await expect(empfange()).resolves.toBe('importiert')
    const [key] = [...objekte.keys()]
    expect(key).toMatch(new RegExp(`^m/${TEAM}/booking-eml/.+\\.eml$`))
    expect(vorher).toMatchObject([{ betreff: 'Buchung', r2_object_key: key, inhalt_text: null, mandant_id: TEAM }])
    expect(zeilen()).toMatchObject([{ r2_object_key: key, status: 'pending', message_id: '<m1@example.org>' }])
    expect(zeilen()[0]!.inhalt_text).toContain('AB12345')
    expect(JSON.parse(zeilen()[0]!.parsed_fields_json!)).toMatchObject({ buchungsnummer: 'AB12345' })
  })

  it('fehlgeschlagene Auswertung verliert die Mail nicht', async () => {
    auswertung.fehler = true
    await expect(empfange()).resolves.toBe('importiert')
    expect(zeilen()).toMatchObject([{ betreff: 'Buchung', r2_object_key: [...objekte.keys()][0], inhalt_text: null }])
    expect(logger.error).toHaveBeenCalledOnce()
  })

  it('Speicherfehler: zweiter Versuch, danach nur der Text', async () => {
    bucket.put.mockRejectedValueOnce(new Error('kurz weg'))
    await empfange()
    expect(zeilen()[0]!.r2_object_key).toBeTruthy()

    bucket.put.mockRejectedValue(new Error('ganz weg'))
    await expect(empfange()).resolves.toBe('importiert')
    const ohne = zeilen().filter((z) => z.r2_object_key === null)
    expect(ohne).toHaveLength(1)
    expect(ohne[0]!.inhalt_text).toContain('AB12345')
  })

  it('speichert Originale bis 25 MB, größere nur als Text', async () => {
    const kopf = `Subject: Buchung\r\nContent-Type: text/plain\r\n\r\n${TEXT}\r\n`
    await empfange(mail(kopf + 'x'.repeat(6 * 1024 * 1024)))
    expect([...objekte.values()][0]).toBeGreaterThan(6 * 1024 * 1024)

    await empfange(mail(kopf + 'x'.repeat(BOOKING_EML_MAX_R2_BYTES)))
    expect(objekte.size).toBe(1)
    expect(zeilen().filter((z) => z.r2_object_key === null)).toHaveLength(1)
  })

  it('schlägt der Eintrag fehl, bleibt keine verwaiste Datei', async () => {
    raw.exec('DROP TABLE booking_import_pending')
    await expect(empfange()).rejects.toThrow()
    expect(bucket.put).toHaveBeenCalledOnce()
    expect(objekte.size).toBe(0)
  })
})
