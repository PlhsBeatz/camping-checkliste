import type { DatabaseSync } from 'node:sqlite'
import { beforeEach, describe, expect, it } from 'vitest'
import { BESTAND_MANDANT_ID as A } from '@/lib/mandanten/bestand'
import {
  gueltigeZeitzone,
  istPlattformLauf,
  markiereTageslauf,
  offeneTeamsFuerTageslauf,
  ortszeit,
} from '@/lib/tageslauf'
import { empfaengerMitUrlaubszugriff } from '@/lib/push-urlaub-empfaenger'
import { asD1, schemaDb } from './helpers/sqlite-d1'

/** Tageslauf je Team (#408) */
let raw: DatabaseSync

beforeEach(() => {
  raw = schemaDb()
  raw.exec(`
    UPDATE mandanten SET zeitzone = 'Europe/Berlin' WHERE id = '${A}';
    INSERT INTO mandanten (id, name, zeitzone) VALUES
      ('team-ny', 'New York', 'America/New_York'),
      ('team-kaputt', 'Kaputt', 'Mars/Olympus');
    INSERT INTO mandanten (id, name, status) VALUES ('team-gesperrt', 'Gesperrt', 'gesperrt');
  `)
})

describe('Zeit je Team', () => {
  it('rechnet Kalendertag und Stunde in der Team-Zeitzone', () => {
    // 03:30 UTC: Berlin 04:30 (Winter), New York Vortag 22:30
    const t = new Date('2027-01-15T03:30:00Z')
    expect(ortszeit(t, 'Europe/Berlin')).toEqual({ datum: '2027-01-15', stunde: 4 })
    expect(ortszeit(t, 'America/New_York')).toEqual({ datum: '2027-01-14', stunde: 22 })
  })

  it('fällt bei ungültiger Zeitzone auf Europe/Berlin zurück', () => {
    expect(gueltigeZeitzone('Mars/Olympus')).toBe('Europe/Berlin')
    expect(gueltigeZeitzone(null)).toBe('Europe/Berlin')
    expect(gueltigeZeitzone('America/New_York')).toBe('America/New_York')
  })

  it('Plattform-Lauf nur zur Stunde 05 UTC', () => {
    expect(istPlattformLauf(new Date('2027-01-15T05:00:00Z'))).toBe(true)
    expect(istPlattformLauf(new Date('2027-01-15T06:00:00Z'))).toBe(false)
  })
})

describe('offeneTeamsFuerTageslauf', () => {
  it('nur aktive Teams, deren Ortszeit 05:00 erreicht hat, je Kalendertag einmal', async () => {
    const db = asD1(raw)
    // 04:00 UTC: Berlin 05:00 → dran (15.); New York 23:00 am 14. → für den 14. noch nicht gelaufen
    const t1 = new Date('2027-01-15T04:00:00Z')
    const offen = await offeneTeamsFuerTageslauf(db, t1, 10)
    const ids = offen.map((t) => t.id)
    expect(ids).toContain(A)
    expect(ids).toContain('team-kaputt')
    expect(offen.find((t) => t.id === 'team-ny')?.heute).toBe('2027-01-14')
    expect(ids).not.toContain('team-gesperrt')
    expect(offen.find((t) => t.id === A)?.heute).toBe('2027-01-15')
    expect(offen.find((t) => t.id === 'team-kaputt')?.zeitzone).toBe('Europe/Berlin')

    for (const t of offen) await markiereTageslauf(db, t.id, t.heute)
    expect(await offeneTeamsFuerTageslauf(db, t1, 10)).toEqual([])

    // 09:00 UTC: New York 04:00 am 15. → noch nicht; 10:00 UTC = 05:00 → dran für den 15.
    expect(await offeneTeamsFuerTageslauf(db, new Date('2027-01-15T09:00:00Z'), 10)).toEqual([])
    expect(
      (await offeneTeamsFuerTageslauf(db, new Date('2027-01-15T10:00:00Z'), 10)).map((t) => [t.id, t.heute])
    ).toEqual([['team-ny', '2027-01-15']])
    // nächster Tag: Berlin wieder dran
    expect(
      (await offeneTeamsFuerTageslauf(db, new Date('2027-01-16T04:00:00Z'), 10)).map((t) => t.id)
    ).toContain(A)
  })

  it('begrenzt die Teams je Aufruf, am längsten nicht gelaufene zuerst', async () => {
    const db = asD1(raw)
    await markiereTageslauf(db, A, '2027-01-14')
    const offen = await offeneTeamsFuerTageslauf(db, new Date('2027-01-15T12:00:00Z'), 2)
    expect(offen).toHaveLength(2)
    expect(offen.map((t) => t.id)).not.toContain(A)
  })
})

describe('empfaengerMitUrlaubszugriff', () => {
  it('Admins immer, Mitglieder nur mit teilnehmendem Mitreisenden, nie fremde Teams', async () => {
    const db = asD1(raw)
    raw.exec(`
      INSERT INTO users (id, email, password_hash, role) VALUES
        ('u-admin', 'a@x.test', 'x', 'standard'), ('u-dabei', 'd@x.test', 'x', 'standard'),
        ('u-nicht', 'n@x.test', 'x', 'standard'), ('u-ohne', 'o@x.test', 'x', 'standard'),
        ('u-fremd', 'f@x.test', 'x', 'standard');
      INSERT INTO mitreisende (id, name, mandant_id) VALUES ('m-dabei', 'Dabei', '${A}'), ('m-nicht', 'Nicht', '${A}');
      INSERT INTO mandant_mitglieder (user_id, mandant_id, rolle, mitreisender_id) VALUES
        ('u-admin', '${A}', 'admin', NULL), ('u-dabei', '${A}', 'member', 'm-dabei'),
        ('u-nicht', '${A}', 'member', 'm-nicht'), ('u-ohne', '${A}', 'member', NULL),
        ('u-fremd', 'team-ny', 'admin', NULL);
      INSERT INTO urlaube (id, titel, startdatum, enddatum, mandant_id) VALUES ('ur1', 'Sommer', '2027-07-01', '2027-07-10', '${A}');
      INSERT INTO urlaub_mitreisende (urlaub_id, mitreisender_id, mandant_id) VALUES ('ur1', 'm-dabei', '${A}');
    `)
    const alle = ['u-admin', 'u-dabei', 'u-nicht', 'u-ohne', 'u-fremd']
    expect(await empfaengerMitUrlaubszugriff(db, A, 'ur1', alle)).toEqual(['u-admin', 'u-dabei'])
    expect(await empfaengerMitUrlaubszugriff(db, 'team-ny', 'ur1', alle)).toEqual([])
    expect(await empfaengerMitUrlaubszugriff(db, A, 'ur1', [])).toEqual([])
  })
})
