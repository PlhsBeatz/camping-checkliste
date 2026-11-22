import type { Vacation } from '@/lib/db/types'

/**
 * Standard-Urlaub der Packliste: der nächste, der heute oder später beginnt;
 * gibt es keinen, der zuletzt begonnene.
 */
export function findNextVacation(vacations: Vacation[], now: Date = new Date()): Vacation | null {
  if (vacations.length === 0) return null

  const today = new Date(now)
  today.setHours(0, 0, 0, 0)

  const startOf = (v: Vacation) => {
    const d = new Date(v.startdatum)
    d.setHours(0, 0, 0, 0)
    return d.getTime()
  }

  const upcoming = vacations.filter((v) => startOf(v) >= today.getTime())
  if (upcoming.length === 0) {
    return [...vacations].sort((a, b) => startOf(b) - startOf(a))[0] ?? null
  }
  return [...upcoming].sort((a, b) => startOf(a) - startOf(b))[0] ?? null
}
