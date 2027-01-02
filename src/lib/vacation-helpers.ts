import { formatLand } from '@/lib/i18n/format'
import { differenceInCalendarDays } from 'date-fns'
import type { Campingplatz, Vacation } from '@/lib/db/types'

export function deriveReisezielName(
  reisezielName: string,
  campingIds: string[],
  allCampingplaetze: Campingplatz[]
): string {
  const trimmed = reisezielName.trim()
  if (trimmed) return trimmed
  const firstId = campingIds[0]
  if (!firstId) return ''
  const cp = allCampingplaetze.find((c) => c.id === firstId)
  if (!cp) return ''
  const loc = [cp.ort, formatLand(cp.land)].filter(Boolean).join(', ')
  return loc || cp.name
}

/** Textschlüssel unter `reiseplan.kopf.countdown`; `tage` füllt den Platzhalter */
export type VacationCountdown = {
  text: 'beendet' | 'nochBisAbreise' | 'heuteLos' | 'letzterTag' | 'laeuftNoch'
  tage: number
  tone: 'upcoming' | 'today' | 'active' | 'past'
}

export function getVacationCountdown(vacation: Vacation): VacationCountdown {
  const today = new Date()
  today.setHours(0, 0, 0, 0)

  const departure = new Date(vacation.abfahrtdatum || vacation.startdatum)
  departure.setHours(0, 0, 0, 0)
  const start = new Date(vacation.startdatum)
  start.setHours(0, 0, 0, 0)
  const end = new Date(vacation.enddatum)
  end.setHours(0, 0, 0, 0)

  const daysUntilDeparture = differenceInCalendarDays(departure, today)
  const daysUntilEnd = differenceInCalendarDays(end, today)

  if (daysUntilEnd < 0) return { text: 'beendet', tage: -daysUntilEnd, tone: 'past' }
  if (daysUntilDeparture > 0) return { text: 'nochBisAbreise', tage: daysUntilDeparture, tone: 'upcoming' }
  if (daysUntilDeparture === 0) return { text: 'heuteLos', tage: 0, tone: 'today' }
  if (daysUntilEnd === 0) return { text: 'letzterTag', tage: 0, tone: 'active' }
  // Heute zählt mit, wie in der Urlaubskachel auf „Heute“ (computeVacationTileCountdown)
  return { text: 'laeuftNoch', tage: daysUntilEnd + 1, tone: 'active' }
}
