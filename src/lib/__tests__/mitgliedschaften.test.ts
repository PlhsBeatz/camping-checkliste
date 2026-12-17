import type { DatabaseSync } from 'node:sqlite'
import type { D1Database } from '@cloudflare/workers-types'
import { beforeEach, describe, expect, it } from 'vitest'
import {
  addMitgliedschaft,
  ergaenzeFehlendeMitgliedschaften,
  getBenutzerMitMitgliedschaft,
  isMitreisenderVerknuepft,
  listMitglieder,
  setMitgliedMitreisender,
  updateMitgliedRolle,
} from '@/lib/db/mitgliedschaften'
import { BESTAND_MANDANT_ID } from '@/lib/mandanten/bestand'
import {
  invitableRoleFromLegacy,
  normalizeUserRole,
  toLegacyInvitableRole,
} from '@/lib/mandanten/legacy-rollen'
import { USER_ROLES } from '@/lib/user-roles'
import { asD1, schemaDb } from './helpers/sqlite-d1'

let raw: DatabaseSync
let db: D1Database

function zeile<T>(sql: string): T | undefined {
  return raw.prepare(sql).get() as T | undefined
}

beforeEach(() => {
  raw = schemaDb()
  db = asD1(raw)
  raw.exec(`
    INSERT INTO mandanten (id, name) VALUES ('team-b', 'Zweites Team');
    INSERT INTO mitreisenden_gruppe (id, name) VALUES ('g1', 'Familie');
    INSERT INTO mitreisende (id, name, gruppe_id) VALUES ('m1', 'Anna', 'g1'), ('m2', 'Ben', 'g1');
    INSERT INTO users (id, email, password_hash, role) VALUES
      ('u-inhaber', 'inhaber@example.test', 'x', 'system_admin'),
      ('u-mitglied', 'mitglied@example.test', 'x', 'standard');
    INSERT INTO mandant_mitglieder (user_id, mandant_id, rolle, mitreisender_id, erstellt_am) VALUES
      ('u-inhaber', 'mandant_bestand', 'owner', NULL, '2024-01-01'),
      ('u-mitglied', 'mandant_bestand', 'member', 'm1', '2024-01-02'),
      ('u-mitglied', 'team-b', 'admin', NULL, '2025-01-01');
  `)
})

describe('getBenutzerMitMitgliedschaft', () => {
  it('nimmt das Team aus dem JWT, wenn der Benutzer dort Mitglied ist', async () => {
    const u = await getBenutzerMitMitgliedschaft(db, 'u-mitglied', 'team-b')
    expect(u?.mitgliedschaft).toMatchObject({ mandantId: 'team-b', rolle: 'admin', mitreisenderId: null })
    expect(u?.mitgliedschaft?.mandant).toMatchObject({ name: 'Zweites Team', status: 'aktiv', zeitzone: 'Europe/Berlin' })
  })

  it('Alt-Token ohne Team: älteste Mitgliedschaft', async () => {
    const u = await getBenutzerMitMitgliedschaft(db, 'u-mitglied', null)
    expect(u?.mitgliedschaft).toMatchObject({ mandantId: BESTAND_MANDANT_ID, rolle: 'member', mitreisenderId: 'm1' })
  })

  it('Team aus dem JWT nicht mehr Mitglied: wechselt auf die übrige Mitgliedschaft', async () => {
    raw.exec("DELETE FROM mandant_mitglieder WHERE user_id = 'u-mitglied' AND mandant_id = 'team-b'")
    const u = await getBenutzerMitMitgliedschaft(db, 'u-mitglied', 'team-b')
    expect(u?.mitgliedschaft?.mandantId).toBe(BESTAND_MANDANT_ID)
  })

  it('ohne Mitgliedschaft: Benutzer ja, Mitgliedschaft null', async () => {
    raw.exec("DELETE FROM mandant_mitglieder WHERE user_id = 'u-mitglied'")
    const u = await getBenutzerMitMitgliedschaft(db, 'u-mitglied', null)
    expect(u?.email).toBe('mitglied@example.test')
    expect(u?.mitgliedschaft).toBeNull()
  })

  it('gesperrtes Team wird mit Status geliefert (Sperre prüft requireAuth)', async () => {
    raw.exec("UPDATE mandanten SET status = 'gesperrt' WHERE id = 'team-b'")
    const u = await getBenutzerMitMitgliedschaft(db, 'u-mitglied', 'team-b')
    expect(u?.mitgliedschaft?.mandant.status).toBe('gesperrt')
  })

  it('unbekannter Benutzer: null', async () => {
    expect(await getBenutzerMitMitgliedschaft(db, 'fehlt', null)).toBeNull()
  })
})

describe('Mitglieder verwalten', () => {
  it('listet nur Mitglieder des Teams mit ihrer Rolle dort', async () => {
    expect(await listMitglieder(db, 'team-b')).toEqual([
      { id: 'u-mitglied', email: 'mitglied@example.test', role: 'admin', mitreisender_id: null, mitreisender_name: null },
    ])
    expect((await listMitglieder(db, BESTAND_MANDANT_ID)).map((m) => m.role)).toEqual(['owner', 'member'])
  })

  it('Rollenwechsel schreibt nur die Mitgliedschaft – Altspalte users.role bleibt unberührt (#403)', async () => {
    const vorher = zeile<{ role: string }>("SELECT role FROM users WHERE id = 'u-inhaber'")?.role
    await updateMitgliedRolle(db, BESTAND_MANDANT_ID, 'u-mitglied', 'owner')
    expect(await updateMitgliedRolle(db, BESTAND_MANDANT_ID, 'u-inhaber', 'member')).toBe('ok')
    expect(zeile<{ role: string }>("SELECT role FROM users WHERE id = 'u-inhaber'")?.role).toBe(vorher)
  })

  it('der letzte Inhaber kann nicht herabgestuft werden', async () => {
    expect(await updateMitgliedRolle(db, BESTAND_MANDANT_ID, 'u-inhaber', 'admin')).toBe('letzter_inhaber')
    expect(zeile<{ rolle: string }>("SELECT rolle FROM mandant_mitglieder WHERE user_id = 'u-inhaber'")?.rolle).toBe(
      'owner'
    )
  })

  it('mit zweitem Inhaber ist das Herabstufen erlaubt', async () => {
    await updateMitgliedRolle(db, BESTAND_MANDANT_ID, 'u-mitglied', 'owner')
    expect(await updateMitgliedRolle(db, BESTAND_MANDANT_ID, 'u-inhaber', 'admin')).toBe('ok')
  })

  it('Nicht-Mitglied: kein_mitglied', async () => {
    expect(await updateMitgliedRolle(db, 'team-b', 'u-inhaber', 'member')).toBe('kein_mitglied')
  })

  it('Mitreisenden verknüpfen: nur die Mitgliedschaft, Altspalten bleiben unberührt (#403)', async () => {
    const vorher = zeile<{ mitreisender_id: string | null }>("SELECT mitreisender_id FROM users WHERE id = 'u-inhaber'")
    await setMitgliedMitreisender(db, BESTAND_MANDANT_ID, 'u-inhaber', 'm2')
    expect(await isMitreisenderVerknuepft(db, BESTAND_MANDANT_ID, 'm2')).toBe(true)
    expect(zeile("SELECT mitreisender_id FROM users WHERE id = 'u-inhaber'")).toEqual(vorher)
    expect(zeile<{ user_id: string | null }>("SELECT user_id FROM mitreisende WHERE id = 'm2'")?.user_id).toBeNull()
  })

  it('neue Mitgliedschaft (Einladung angenommen)', async () => {
    raw.exec("INSERT INTO users (id, email, password_hash, role) VALUES ('u-neu', 'neu@example.test', 'x', 'standard')")
    await addMitgliedschaft(db, { userId: 'u-neu', mandantId: 'team-b', rolle: 'member', mitreisenderId: null })
    expect((await getBenutzerMitMitgliedschaft(db, 'u-neu', null))?.mitgliedschaft?.mandantId).toBe('team-b')
  })
})

describe('Backup aus 1.x importiert (Benutzer ohne Mitgliedschaft)', () => {
  it('ergänzt Mitgliedschaften im Bestands-Team mit Rolle und Mitreisendem aus users', async () => {
    raw.exec(`
      INSERT INTO users (id, email, password_hash, role, mitreisender_id) VALUES
        ('u-alt-admin', 'alt-admin@example.test', 'x', 'admin', 'm2'),
        ('u-alt-inhaber', 'alt-inhaber@example.test', 'x', 'system_admin', NULL);
    `)
    expect(await ergaenzeFehlendeMitgliedschaften(db, ['u-alt-admin', 'u-alt-inhaber'])).toBe(2)
    expect((await getBenutzerMitMitgliedschaft(db, 'u-alt-admin', null))?.mitgliedschaft).toMatchObject({
      mandantId: BESTAND_MANDANT_ID,
      rolle: 'admin',
      mitreisenderId: 'm2',
    })
    expect((await getBenutzerMitMitgliedschaft(db, 'u-alt-inhaber', null))?.mitgliedschaft?.rolle).toBe('owner')
  })

  it('lässt bestehende Mitgliedschaften unberührt und ist wiederholbar', async () => {
    expect(await ergaenzeFehlendeMitgliedschaften(db, ['u-mitglied', 'u-inhaber'])).toBe(0)
    expect((await getBenutzerMitMitgliedschaft(db, 'u-mitglied', 'team-b'))?.mitgliedschaft?.rolle).toBe('admin')
  })

  it('ist der Mitreisende im Team schon vergeben, entsteht die Mitgliedschaft ohne ihn', async () => {
    raw.exec("INSERT INTO users (id, email, password_hash, role) VALUES ('u-alt', 'alt@example.test', 'x', 'standard')")
    // users.mitreisender_id ist UNIQUE – den Konflikt erzeugt eine abweichende Mitgliedschaft
    raw.exec("UPDATE mandant_mitglieder SET mitreisender_id = 'm2' WHERE user_id = 'u-inhaber'")
    raw.exec("UPDATE users SET mitreisender_id = 'm2' WHERE id = 'u-alt'")
    expect(await ergaenzeFehlendeMitgliedschaften(db, ['u-alt'])).toBe(1)
    expect((await getBenutzerMitMitgliedschaft(db, 'u-alt', null))?.mitgliedschaft).toMatchObject({
      rolle: 'member',
      mitreisenderId: null,
    })
  })
})

describe('Altwerte der Rollen (1.x)', () => {
  it('übersetzt hin und zurück', () => {
    expect(normalizeUserRole('system_admin')).toBe('owner')
    expect(normalizeUserRole('standard')).toBe('member')
    expect(normalizeUserRole('admin')).toBe('admin')
    expect(normalizeUserRole('unbekannt')).toBeNull()
    expect(normalizeUserRole(undefined)).toBeNull()
    for (const role of USER_ROLES) expect(normalizeUserRole(role)).toBe(role)
  })

  it('Einladungen speichern weiter admin/standard', () => {
    expect(toLegacyInvitableRole('member')).toBe('standard')
    expect(toLegacyInvitableRole('admin')).toBe('admin')
    expect(invitableRoleFromLegacy('standard')).toBe('member')
    expect(invitableRoleFromLegacy('admin')).toBe('admin')
  })

  it('Konten außerhalb des Backups (z. B. nach dem Löschen eines Teams) bleiben ohne Team', async () => {
    raw.exec("INSERT INTO users (id, email, password_hash, role) VALUES ('u-verwaist', 'v@example.test', 'x', 'standard')")
    expect(await ergaenzeFehlendeMitgliedschaften(db, ['u-anderes'])).toBe(0)
    expect((await getBenutzerMitMitgliedschaft(db, 'u-verwaist', null))?.mitgliedschaft).toBeNull()
  })
})
