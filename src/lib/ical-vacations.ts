import { createTranslator } from 'next-intl'
import { DEFAULT_LOCALE, type Locale } from '@/i18n/config'
import { nachrichten } from '@/lib/i18n/messages'
import { addCalendarDays, normalizeCalendarDate } from '@/lib/app-timezone'
import type { Vacation, VacationCampingStay } from '@/lib/db/types'

export type IcalView = 'summary' | 'stays'

export const ICAL_FEED_KEYS = ['summary', 'summary_dep', 'stays', 'stays_dep'] as const
export type IcalFeedKey = (typeof ICAL_FEED_KEYS)[number]

export function icalFeedKey(view: IcalView, includeDeparture: boolean): IcalFeedKey {
  if (view === 'summary') return includeDeparture ? 'summary_dep' : 'summary'
  return includeDeparture ? 'stays_dep' : 'stays'
}

export function parseIcalView(raw: string | null): IcalView | null {
  if (raw == null || raw === '' || raw === 'summary') return 'summary'
  if (raw === 'stays') return 'stays'
  return null
}

export function parseIncludeDeparture(raw: string | null): boolean {
  if (raw == null || raw === '' || raw === '0' || raw === 'false') return false
  return raw === '1' || raw === 'true'
}

type VEvent = {
  uid: string
  summary: string
  description: string
  dtStart: string
  dtEndExclusive: string
}

function escapeIcsText(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n')
}

function ymdToIcsDate(ymd: string): string {
  return normalizeCalendarDate(ymd).replace(/-/g, '')
}

function foldLine(line: string): string {
  if (line.length <= 75) return line
  const parts: string[] = []
  let remaining = line
  parts.push(remaining.slice(0, 75))
  remaining = remaining.slice(75)
  while (remaining.length > 0) {
    parts.push(` ${remaining.slice(0, 74)}`)
    remaining = remaining.slice(74)
  }
  return parts.join('\r\n')
}

function buildVEvent(event: VEvent): string {
  const lines = [
    'BEGIN:VEVENT',
    `UID:${event.uid}`,
    `DTSTAMP:${formatUtcStamp(new Date())}`,
    `DTSTART;VALUE=DATE:${ymdToIcsDate(event.dtStart)}`,
    `DTEND;VALUE=DATE:${ymdToIcsDate(event.dtEndExclusive)}`,
    `SUMMARY:${escapeIcsText(event.summary)}`,
    `DESCRIPTION:${escapeIcsText(event.description)}`,
    'END:VEVENT',
  ]
  return lines.map(foldLine).join('\r\n')
}

function formatUtcStamp(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return (
    `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T` +
    `${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`
  )
}

function icalT(locale?: Locale) {
  const l = locale ?? DEFAULT_LOCALE
  return createTranslator({ locale: l, messages: nachrichten(l), namespace: 'integrationen.ical' })
}

type IcalT = ReturnType<typeof icalT>

function vacationDescription(t: IcalT, v: Vacation): string {
  const parts = [
    v.reiseziel_name?.trim() ? t('ziel', { wert: v.reiseziel_name.trim() }) : null,
    t('start', { datum: normalizeCalendarDate(v.startdatum) }),
    v.abfahrtdatum?.trim() ? t('abfahrt', { datum: normalizeCalendarDate(v.abfahrtdatum) }) : null,
    t('ende', { datum: normalizeCalendarDate(v.enddatum) }),
  ]
  return parts.filter(Boolean).join('\n')
}

function hasDistinctAbfahrtdatum(v: Vacation): boolean {
  const abfahrt = v.abfahrtdatum?.trim()
  if (!abfahrt) return false
  return normalizeCalendarDate(abfahrt) !== normalizeCalendarDate(v.startdatum)
}

function departureEvent(t: IcalT, v: Vacation): VEvent | null {
  if (!hasDistinctAbfahrtdatum(v)) return null
  const day = normalizeCalendarDate(v.abfahrtdatum!)
  return {
    uid: `vacation-${v.id}-departure@camping-packliste`,
    summary: t('abfahrtTitel', { titel: v.titel }),
    description: vacationDescription(t, v),
    dtStart: day,
    dtEndExclusive: addCalendarDays(day, 1),
  }
}

function summaryEvent(t: IcalT, v: Vacation): VEvent {
  const start = normalizeCalendarDate(v.startdatum)
  const end = normalizeCalendarDate(v.enddatum)
  return {
    uid: `vacation-${v.id}@camping-packliste`,
    summary: v.titel,
    description: vacationDescription(t, v),
    dtStart: start,
    dtEndExclusive: addCalendarDays(end, 1),
  }
}

function stayEvent(t: IcalT, v: Vacation, stay: VacationCampingStay): VEvent {
  const start = normalizeCalendarDate(stay.start_datum || v.startdatum)
  const end = normalizeCalendarDate(stay.end_datum || v.enddatum)
  const placeName = stay.campingplatz?.name?.trim() || v.titel
  return {
    uid: `vacation-stay-${stay.id}@camping-packliste`,
    summary: placeName,
    description: [
      t('urlaub', { titel: v.titel }),
      stay.campingplatz?.name?.trim() ? t('campingplatz', { name: stay.campingplatz.name.trim() }) : null,
      vacationDescription(t, v),
    ]
      .filter(Boolean)
      .join('\n'),
    dtStart: start,
    dtEndExclusive: addCalendarDays(end, 1),
  }
}

export function buildVacationsIcs(options: {
  vacations: Vacation[]
  staysByVacationId: Map<string, VacationCampingStay[]>
  view: IcalView
  includeDeparture: boolean
  calendarName?: string
  /** Sprache der Termintexte (#414), beim Feed die des Teams */
  locale?: Locale
}): string {
  const { vacations, staysByVacationId, view, includeDeparture } = options
  const t = icalT(options.locale)
  const calendarName = options.calendarName ?? t('standardKalender')

  const events: VEvent[] = []

  for (const v of vacations) {
    if (view === 'summary') {
      events.push(summaryEvent(t, v))
    } else {
      const stays = staysByVacationId.get(v.id) ?? []
      if (stays.length === 0) {
        events.push(summaryEvent(t, v))
      } else {
        for (const stay of stays) {
          events.push(stayEvent(t, v, stay))
        }
      }
    }

    if (includeDeparture) {
      const dep = departureEvent(t, v)
      if (dep) events.push(dep)
    }
  }

  const header = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Camping Packliste//Urlaubskalender//DE',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeIcsText(calendarName)}`,
  ]

  const body = events.map(buildVEvent)
  return [...header, ...body, 'END:VCALENDAR'].join('\r\n') + '\r\n'
}

/** Die vier Feeds; Bezeichnungen über `icalFeedTexte` in der Sprache des Empfängers (#414) */
export const ICAL_FEED_META: {
  feedKey: IcalFeedKey
  view: IcalView
  includeDeparture: boolean
}[] = [
  { feedKey: 'summary', view: 'summary', includeDeparture: false },
  { feedKey: 'summary_dep', view: 'summary', includeDeparture: true },
  { feedKey: 'stays', view: 'stays', includeDeparture: false },
  { feedKey: 'stays_dep', view: 'stays', includeDeparture: true },
]

/** Bezeichnung, Beschreibung und Kalendername eines Feeds */
export function icalFeedTexte(
  feedKey: IcalFeedKey,
  locale?: Locale
): { label: string; description: string; calendarName: string } {
  const t = icalT(locale)
  return {
    label: t(`feeds.${feedKey}.label`),
    description: t(`feeds.${feedKey}.description`),
    calendarName: t(`feeds.${feedKey}.calendarName`),
  }
}
