import { describe, expect, it, vi } from 'vitest'
import type { D1Database } from '@cloudflare/workers-types'
import { ApiError } from '@/lib/api-handler'
import {
  mitreisendeFuerAntwort,
  requireUrlaubZugriff,
  resolveUrlaubZugriff,
  sichtbareUrlaube,
  type ZugriffsKontext,
} from '@/lib/vacation-access'

/** Minimales D1-Double: liefert die vorgegebene Zeile und merkt sich die Bind-Werte */
function fakeDb(row: Record<string, unknown> | null) {
  const bind = vi.fn(() => ({ first: async () => row }))
  const prepare = vi.fn(() => ({ bind }))
  return { db: { prepare } as unknown as D1Database, prepare, bind }
}

const urlaub = { id: 'u1', titel: 'Ostsee', startdatum: '2027-07-01', enddatum: '2027-07-14' }
const T = 'team1'
const admin: ZugriffsKontext = { role: 'admin', mitreisenderId: null, mandantId: T }
const systemAdmin: ZugriffsKontext = { role: 'owner', mitreisenderId: 'm9', mandantId: T }
const mitglied: ZugriffsKontext = { role: 'member', mitreisenderId: 'm1', mandantId: T }
const ohneMitreisender: ZugriffsKontext = { role: 'member', mitreisenderId: null, mandantId: T }
const gast: ZugriffsKontext = { role: 'guest', mitreisenderId: 'm1', mandantId: T }

describe('resolveUrlaubZugriff', () => {
  it('Admin und Inhaber: jeder vorhandene Urlaub, alle Rechte', async () => {
    for (const ctx of [admin, systemAdmin]) {
      const { db } = fakeDb({ ...urlaub, zugriff_mitglied: 0 })
      expect(await resolveUrlaubZugriff(db, ctx, 'u1')).toEqual({
        urlaub,
        lesen: true,
        packen: true,
        bearbeiten: true,
      })
    }
  })

  it('Mitglied mit Teilnahme: lesen und packen, nicht bearbeiten', async () => {
    const { db, bind } = fakeDb({ ...urlaub, zugriff_mitglied: 1 })
    expect(await resolveUrlaubZugriff(db, mitglied, 'u1')).toEqual({
      urlaub,
      lesen: true,
      packen: true,
      bearbeiten: false,
    })
    expect(bind).toHaveBeenCalledWith('m1', 'u1', T)
  })

  it('Gast (#406): mit Teilnahme lesen und packen, ohne Teilnahme kein Zugriff', async () => {
    expect(await resolveUrlaubZugriff(fakeDb({ ...urlaub, zugriff_mitglied: 1 }).db, gast, 'u1')).toMatchObject({
      packen: true,
      bearbeiten: false,
    })
    expect(await resolveUrlaubZugriff(fakeDb({ ...urlaub, zugriff_mitglied: 0 }).db, gast, 'u1')).toBeNull()
  })

  it('Mitglied ohne Teilnahme: kein Zugriff', async () => {
    const { db } = fakeDb({ ...urlaub, zugriff_mitglied: 0 })
    expect(await resolveUrlaubZugriff(db, mitglied, 'u1')).toBeNull()
  })

  it('Mitglied ohne verknüpften Mitreisenden: kein Zugriff', async () => {
    const { db } = fakeDb({ ...urlaub, zugriff_mitglied: 1 })
    expect(await resolveUrlaubZugriff(db, ohneMitreisender, 'u1')).toBeNull()
  })

  it('unbekannter Urlaub: null – auch für Admins', async () => {
    const { db } = fakeDb(null)
    expect(await resolveUrlaubZugriff(db, admin, 'fehlt')).toBeNull()
  })

  it('leere ID: null ohne D1-Abfrage', async () => {
    const { db, prepare } = fakeDb(urlaub)
    expect(await resolveUrlaubZugriff(db, admin, '')).toBeNull()
    expect(prepare).not.toHaveBeenCalled()
  })
})

describe('requireUrlaubZugriff', () => {
  it('fremder und unbekannter Urlaub ergeben dieselbe 404', async () => {
    for (const row of [null, { ...urlaub, zugriff_mitglied: 0 }]) {
      const { db } = fakeDb(row)
      const err = await requireUrlaubZugriff(db, mitglied, 'u1').catch((e: unknown) => e)
      expect(err).toBeInstanceOf(ApiError)
      expect(err).toMatchObject({ status: 404, message: 'Urlaub nicht gefunden' })
    }
  })
})

describe('sichtbareUrlaube und mitreisendeFuerAntwort (#406)', () => {
  it('Admin alle, mit Mitreisendem gefiltert, ohne Mitreisenden keine', () => {
    expect(sichtbareUrlaube({ role: 'admin', mitreisenderId: null })).toEqual({ alle: true })
    expect(sichtbareUrlaube({ role: 'member', mitreisenderId: 'm1' })).toEqual({ mitreisenderId: 'm1' })
    expect(sichtbareUrlaube({ role: 'guest', mitreisenderId: 'm1' })).toEqual({ mitreisenderId: 'm1' })
    expect(sichtbareUrlaube({ role: 'member', mitreisenderId: null })).toBeNull()
  })

  it('Gäste sehen keine Konto-E-Mail, Rolle oder Gewicht', () => {
    const liste = [{ id: 'm1', user_email: 'a@example.test', user_role: 'owner', koerpergewicht: 80 }]
    expect(mitreisendeFuerAntwort({ role: 'member' }, liste)).toEqual(liste)
    expect(mitreisendeFuerAntwort({ role: 'guest' }, liste)).toEqual([
      { id: 'm1', user_email: null, user_role: null, koerpergewicht: null },
    ])
  })
})
