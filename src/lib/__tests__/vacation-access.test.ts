import { describe, expect, it, vi } from 'vitest'
import type { D1Database } from '@cloudflare/workers-types'
import { ApiError } from '@/lib/api-handler'
import { requireUrlaubZugriff, resolveUrlaubZugriff, type ZugriffsKontext } from '@/lib/vacation-access'

/** Minimales D1-Double: liefert die vorgegebene Zeile und merkt sich die Bind-Werte */
function fakeDb(row: Record<string, unknown> | null) {
  const bind = vi.fn(() => ({ first: async () => row }))
  const prepare = vi.fn(() => ({ bind }))
  return { db: { prepare } as unknown as D1Database, prepare, bind }
}

const urlaub = { id: 'u1', titel: 'Ostsee', startdatum: '2027-07-01', enddatum: '2027-07-14' }
const admin: ZugriffsKontext = { role: 'admin', mitreisenderId: null }
const systemAdmin: ZugriffsKontext = { role: 'system_admin', mitreisenderId: 'm9' }
const mitglied: ZugriffsKontext = { role: 'standard', mitreisenderId: 'm1' }
const ohneMitreisender: ZugriffsKontext = { role: 'standard', mitreisenderId: null }

describe('resolveUrlaubZugriff', () => {
  it('Admin und System-Admin: jeder vorhandene Urlaub, alle Rechte', async () => {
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
    expect(bind).toHaveBeenCalledWith('m1', 'u1')
  })

  it('Mitglied ohne Teilnahme: kein Zugriff', async () => {
    const { db } = fakeDb({ ...urlaub, zugriff_mitglied: 0 })
    expect(await resolveUrlaubZugriff(db, mitglied, 'u1')).toBeNull()
  })

  it('Standard ohne verknüpften Mitreisenden: kein Zugriff', async () => {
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
