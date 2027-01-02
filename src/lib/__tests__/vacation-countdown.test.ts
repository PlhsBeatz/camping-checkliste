import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Vacation } from '@/lib/db/types'
import { computeVacationTileCountdown } from '@/lib/attention-feed'
import { getVacationCountdown } from '@/lib/vacation-helpers'

const urlaub = { startdatum: '2026-07-01', enddatum: '2026-07-10', abfahrtdatum: null } as unknown as Vacation

describe('Countdown im laufenden Urlaub (#587)', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it.each([
    ['2026-07-07', 'laeuftNoch', 4],
    ['2026-07-08', 'laeuftNoch', 3],
    ['2026-07-09', 'laeuftNoch', 2],
    ['2026-07-10', 'letzterTag', 0],
  ])('%s: %s, %i Tage', (heute, text, tage) => {
    vi.setSystemTime(new Date(`${heute}T12:00:00`))
    expect(getVacationCountdown(urlaub)).toEqual({ text, tage, tone: 'active' })
  })

  it('zählt wie die Urlaubskachel auf „Heute“', () => {
    for (const heute of ['2026-07-07', '2026-07-08', '2026-07-09']) {
      vi.setSystemTime(new Date(`${heute}T12:00:00`))
      expect(getVacationCountdown(urlaub).tage).toBe(computeVacationTileCountdown(urlaub, heute).countdownDays)
    }
  })
})
