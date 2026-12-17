import type { DatabaseSync } from 'node:sqlite'
import type { D1Database } from '@cloudflare/workers-types'
import { beforeEach, describe, expect, it } from 'vitest'
import { BESTAND_MANDANT_ID as A } from '@/lib/mandanten/bestand'
import { asD1, schemaDb } from './helpers/sqlite-d1'
import { gueltigeSocketTeilnehmer, parseTeilnehmer, type PackingSyncTeilnehmer } from '@/lib/packing-sync-auth'

/** Erneute Prüfung bestehender Packlisten-WebSockets (#405) */
let raw: DatabaseSync
let db: D1Database

beforeEach(() => {
  raw = schemaDb()
  raw.exec(`
    INSERT INTO mandanten (id, name) VALUES ('team-b', 'Berg');
    INSERT INTO users (id, email, password_hash, role) VALUES
      ('u1', 'u1@example.test', 'x', 'standard'), ('u2', 'u2@example.test', 'x', 'standard');
    INSERT INTO mandant_mitglieder (user_id, mandant_id, rolle, erstellt_am) VALUES
      ('u1', '${A}', 'owner', '2026-01-01'), ('u2', '${A}', 'member', '2026-01-01'),
      ('u2', 'team-b', 'owner', '2026-06-01');
  `)
  db = asD1(raw) as unknown as D1Database
})

const u1: PackingSyncTeilnehmer = { userId: 'u1', mandantId: A, tokenVersion: 0 }
const u2: PackingSyncTeilnehmer = { userId: 'u2', mandantId: A, tokenVersion: 0 }

describe('gueltigeSocketTeilnehmer', () => {
  it('Mitglieder mit gültiger Sitzung bleiben verbunden', async () => {
    const istGueltig = await gueltigeSocketTeilnehmer(db, [u1, u2])
    expect(istGueltig(u1)).toBe(true)
    expect(istGueltig(u2)).toBe(true)
  })

  it('aus dem Team entfernt → ungültig, auch wenn noch Mitglied eines anderen Teams', async () => {
    raw.exec(`DELETE FROM mandant_mitglieder WHERE user_id = 'u2' AND mandant_id = '${A}'`)
    const istGueltig = await gueltigeSocketTeilnehmer(db, [u1, u2])
    expect(istGueltig(u1)).toBe(true)
    expect(istGueltig(u2)).toBe(false)
  })

  it('widerrufene Sitzung, gelöschtes Konto oder gesperrtes Team → ungültig', async () => {
    raw.exec("UPDATE users SET token_version = 1 WHERE id = 'u1'")
    expect((await gueltigeSocketTeilnehmer(db, [u1]))(u1)).toBe(false)
    raw.exec(`UPDATE mandanten SET status = 'gesperrt' WHERE id = '${A}'`)
    expect((await gueltigeSocketTeilnehmer(db, [u2]))(u2)).toBe(false)
    const unbekannt = { userId: 'weg', mandantId: A, tokenVersion: 0 }
    expect((await gueltigeSocketTeilnehmer(db, [unbekannt]))(unbekannt)).toBe(false)
  })
})

describe('parseTeilnehmer', () => {
  it('liest den internen Header und verwirft Unvollständiges', () => {
    expect(parseTeilnehmer(JSON.stringify(u1))).toEqual(u1)
    expect(parseTeilnehmer(null)).toBeNull()
    expect(parseTeilnehmer('kein json')).toBeNull()
    expect(parseTeilnehmer(JSON.stringify({ userId: 'u1' }))).toBeNull()
  })
})
