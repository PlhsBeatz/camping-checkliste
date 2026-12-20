import type { DatabaseSync } from 'node:sqlite'
import { beforeEach, describe, expect, it } from 'vitest'
import { BESTAND_MANDANT_ID as A } from '@/lib/mandanten/bestand'
import {
  acceptInvitation,
  createInvitation,
  EINLADUNG_GUELTIG_TAGE,
  getInvitationByToken,
  loescheKontoOhneMitgliedschaft,
} from '@/lib/db/users'
import { asD1, schemaDb } from './helpers/sqlite-d1'

/** Einladungen laufen ab und gelten nur für aktive Teams (Sicherheitsreview #417) */
let raw: DatabaseSync

beforeEach(() => {
  raw = schemaDb()
  raw.exec(`
    INSERT INTO users (id, email, password_hash, role) VALUES ('u-a', 'a@example.test', 'x', 'standard');
    INSERT INTO mitreisende (id, name, mandant_id) VALUES ('m1', 'Mia', '${A}');
  `)
})

const db = () => asD1(raw)

describe('Einladungen', () => {
  it(`gelten ${EINLADUNG_GUELTIG_TAGE} Tage ab Erstellung`, async () => {
    const inv = await createInvitation(db(), A, 'm1', 'member', 'u-a')
    expect(inv).not.toBeNull()
    const zeile = raw.prepare('SELECT ablauf, eingeladen_am FROM einladungen WHERE id = ?').get(inv!.id) as {
      ablauf: string
      eingeladen_am: string
    }
    const tage = (Date.parse(`${zeile.ablauf}Z`) - Date.parse(`${zeile.eingeladen_am}Z`)) / 86_400_000
    expect(Math.round(tage)).toBe(EINLADUNG_GUELTIG_TAGE)
    expect((await getInvitationByToken(db(), inv!.token))?.id).toBe(inv!.id)
  })

  it('abgelaufene Einladungen sind weder lesbar noch annehmbar', async () => {
    const inv = await createInvitation(db(), A, 'm1', 'member', 'u-a')
    raw.exec(`UPDATE einladungen SET ablauf = datetime('now', '-1 minute') WHERE id = '${inv!.id}'`)
    expect(await getInvitationByToken(db(), inv!.token)).toBeNull()
    expect(await acceptInvitation(db(), A, inv!.id)).toBe(false)
  })

  it('ältere Einladungen ohne Ablauf verfallen ab dem Einladungsdatum', async () => {
    const inv = await createInvitation(db(), A, 'm1', 'member', 'u-a')
    raw.exec(`UPDATE einladungen SET ablauf = NULL, eingeladen_am = datetime('now', '-${EINLADUNG_GUELTIG_TAGE + 1} days') WHERE id = '${inv!.id}'`)
    expect(await getInvitationByToken(db(), inv!.token)).toBeNull()
    raw.exec(`UPDATE einladungen SET eingeladen_am = datetime('now', '-1 day') WHERE id = '${inv!.id}'`)
    expect((await getInvitationByToken(db(), inv!.token))?.id).toBe(inv!.id)
  })

  it('gilt nicht für gesperrte Teams', async () => {
    const inv = await createInvitation(db(), A, 'm1', 'member', 'u-a')
    raw.exec(`UPDATE mandanten SET status = 'gesperrt' WHERE id = '${A}'`)
    expect(await getInvitationByToken(db(), inv!.token)).toBeNull()
  })

  it('entfernt nur Konten ohne Mitgliedschaft', async () => {
    raw.exec(`
      INSERT INTO users (id, email, password_hash, role) VALUES ('u-neu', 'neu@example.test', 'x', 'standard');
      INSERT INTO mandant_mitglieder (user_id, mandant_id, rolle) VALUES ('u-a', '${A}', 'owner');
    `)
    await loescheKontoOhneMitgliedschaft(db(), 'u-neu')
    await loescheKontoOhneMitgliedschaft(db(), 'u-a')
    expect(raw.prepare("SELECT id FROM users WHERE id IN ('u-neu', 'u-a')").all()).toEqual([{ id: 'u-a' }])
  })
})
