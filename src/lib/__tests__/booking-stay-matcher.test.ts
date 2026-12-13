import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { D1Database } from '@cloudflare/workers-types'

// Die DB-Zugriffe werden gemockt – getestet wird nur die Bewertungslogik.
const dbMock = vi.hoisted(() => ({
  getVacations: vi.fn(),
  getCampingplaetze: vi.fn(),
  getCampingStaysForVacations: vi.fn(),
}))
vi.mock('@/lib/db/vacations', () => ({ getVacations: dbMock.getVacations }))
vi.mock('@/lib/db/campingplaetze', () => ({
  getCampingplaetze: dbMock.getCampingplaetze,
  getCampingStaysForVacations: dbMock.getCampingStaysForVacations,
}))

import { suggestStayMatch } from '@/lib/booking-stay-matcher'

const db = {} as D1Database

const VACATIONS = [
  { id: 'v-sommer', titel: 'Sommer an der See', startdatum: '2026-07-10', enddatum: '2026-07-24' },
  { id: 'v-herbst', titel: 'Herbst im Wald', startdatum: '2026-10-01', enddatum: '2026-10-08' },
]

const PLAETZE = [
  { id: 'cp-see', name: 'Seeblick Camping', ort: 'Plön' },
  { id: 'cp-wald', name: 'Waldcamping Harz', ort: 'Wernigerode' },
]

function stay(id: string, campingplatzId: string, name: string, start: string, end: string, nr?: string) {
  return {
    id,
    campingplatz_id: campingplatzId,
    campingplatz: { name },
    start_datum: start,
    end_datum: end,
    buchungsnummer: nr ?? null,
  }
}

beforeEach(() => {
  dbMock.getVacations.mockResolvedValue(VACATIONS)
  dbMock.getCampingplaetze.mockResolvedValue(PLAETZE)
  dbMock.getCampingStaysForVacations.mockResolvedValue(
    new Map([
      ['v-sommer', [stay('s1', 'cp-see', 'Seeblick Camping', '2026-07-12', '2026-07-19', 'AB-1')]],
      ['v-herbst', [stay('s2', 'cp-wald', 'Waldcamping Harz', '2026-10-01', '2026-10-08')]],
    ])
  )
})

describe('suggestStayMatch', () => {
  it('Buchungsnummer + Platz + Datum → hohe Sicherheit', async () => {
    const result = await suggestStayMatch(db, 'team-a', {
      buchungsnummer: 'AB-1',
      campingplatz_name: 'Seeblick Camping',
      start_datum: '2026-07-12',
      end_datum: '2026-07-19',
    })
    expect(result).toMatchObject({ urlaub_id: 'v-sommer', stay_id: 's1', confidence: 'high' })
  })

  it('findet den Platz über den Betreff, wenn der Parser keinen Namen hat', async () => {
    const result = await suggestStayMatch(db, 'team-a', {}, { betreff: 'Ihre Buchung im Waldcamping Harz' })
    expect(result).toMatchObject({
      urlaub_id: 'v-herbst',
      stay_id: 's2',
      suggested_start_datum: '2026-10-01',
      suggested_end_datum: '2026-10-08',
    })
  })

  it('ohne verwertbare Hinweise → kein Vorschlag', async () => {
    expect(await suggestStayMatch(db, 'team-a', { start_datum: '2027-03-01' })).toBeNull()
  })

  it('ohne Urlaube → kein Vorschlag (und keine weiteren Abfragen)', async () => {
    dbMock.getVacations.mockResolvedValue([])
    dbMock.getCampingplaetze.mockClear()
    expect(await suggestStayMatch(db, 'team-a', { buchungsnummer: 'AB-1' })).toBeNull()
    expect(dbMock.getCampingplaetze).not.toHaveBeenCalled()
  })
})
