import { differenceInCalendarDays, format, isSameMonth, isSameYear, parseISO } from 'date-fns'
import { dateFnsLocale } from '@/lib/i18n/format'

/** „10.–14. Dez. 2026“ / „28. Dez. 2026 – 3. Jan. 2027“ */
export function formatStayDateRange(start: string | null, end: string | null) {
  if (!start) return 'Kein Datum'
  const startDate = new Date(start)
  if (!end || end === start) {
    return format(startDate, 'd. MMM yyyy', { locale: dateFnsLocale() })
  }
  const endDate = new Date(end)
  if (isSameYear(startDate, endDate) && isSameMonth(startDate, endDate)) {
    return `${format(startDate, 'd.', { locale: dateFnsLocale() })}–${format(endDate, 'd. MMM yyyy', { locale: dateFnsLocale() })}`
  }
  if (isSameYear(startDate, endDate)) {
    return `${format(startDate, 'd. MMM', { locale: dateFnsLocale() })} – ${format(endDate, 'd. MMM yyyy', { locale: dateFnsLocale() })}`
  }
  return `${format(startDate, 'd. MMM yyyy', { locale: dateFnsLocale() })} – ${format(endDate, 'd. MMM yyyy', { locale: dateFnsLocale() })}`
}

/** Anzahl Nächte zwischen zwei Kalendertagen (0 bei fehlendem Datum). */
export function stayNights(start: string | null, end: string | null) {
  if (!start || !end) return 0
  const diff = differenceInCalendarDays(parseISO(end.slice(0, 10)), parseISO(start.slice(0, 10)))
  return diff > 0 ? diff : 0
}

export function formatNights(n: number) {
  return `${n} ${n === 1 ? 'Nacht' : 'Nächte'}`
}

/** „4 h 50 min“ */
export function formatDurationMinutes(durationMinutes: number) {
  const hours = Math.floor(durationMinutes / 60)
  const minutes = Math.round(durationMinutes % 60)
  const parts: string[] = []
  if (hours > 0) parts.push(`${hours} h`)
  if (minutes > 0 || hours === 0) parts.push(`${minutes} min`)
  return parts.join(' ')
}

/** „10. bis 20. Dezember 2026“ */
export function formatVacationDateRange(start: string, end: string) {
  const startDate = new Date(start)
  const endDate = new Date(end)
  const sameYear = isSameYear(startDate, endDate)
  const sameMonth = isSameMonth(startDate, endDate)
  if (sameYear && sameMonth) {
    return `${format(startDate, 'd.', { locale: dateFnsLocale() })} bis ${format(endDate, 'd. LLLL yyyy', { locale: dateFnsLocale() })}`
  }
  if (sameYear) {
    return `${format(startDate, 'd. LLLL', { locale: dateFnsLocale() })} bis ${format(endDate, 'd. LLLL yyyy', { locale: dateFnsLocale() })}`
  }
  return `${format(startDate, 'd. LLLL yyyy', { locale: dateFnsLocale() })} bis ${format(endDate, 'd. LLLL yyyy', { locale: dateFnsLocale() })}`
}
