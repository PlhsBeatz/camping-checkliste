import type { Vacation, VacationCampingStay } from '@/lib/db/types'
import { normalizeCalendarDate } from '@/lib/app-timezone'
import { getDepartureDate } from '@/lib/trip-readiness'
import {
  findHomeToFirstStaySegment,
  findSegmentForStayPair,
  getSegmentTravelDayRange,
  type TravelLegPhase,
  type TravelSegment,
} from '@/lib/travel-segment'

/** Stand eines Aufenthalts relativ zu heute. */
export type StayTimelineState = 'past' | 'current' | 'upcoming'

export type LegType = 'arrival' | 'transfer' | 'return'

export const LEG_LABEL: Record<LegType, string> = {
  arrival: 'Anreise',
  transfer: 'Weiterfahrt',
  return: 'Heimfahrt',
}

export type TimelineItem =
  | { kind: 'departure'; key: string; date: string; past: boolean }
  | {
      kind: 'leg'
      key: string
      legType: LegType
      segment: TravelSegment
      date: string | null
      phase: TravelLegPhase
    }
  | {
      kind: 'stay'
      key: string
      stay: VacationCampingStay
      /** Position in der sortierten Aufenthaltsliste (0-basiert). */
      index: number
      state: StayTimelineState
      date: string | null
    }
  | { kind: 'same-place'; key: string; past: boolean }
  | { kind: 'home-arrival'; key: string; date: string; past: boolean }
  | { kind: 'today'; key: string; date: string }

export function getStayTimelineState(stay: VacationCampingStay, today: string): StayTimelineState {
  const start = stay.start_datum ? normalizeCalendarDate(stay.start_datum) : ''
  const end = stay.end_datum ? normalizeCalendarDate(stay.end_datum) : ''
  if (end && end < today) return 'past'
  if (start && start <= today) return 'current'
  return 'upcoming'
}

function isItemPast(item: TimelineItem): boolean {
  switch (item.kind) {
    case 'departure':
    case 'home-arrival':
    case 'same-place':
      return item.past
    case 'leg':
      return item.phase === 'past'
    case 'stay':
      return item.state === 'past'
    case 'today':
      return false
  }
}

type BuildInput = {
  vacation: Vacation
  /** Nach sort_index sortiert. */
  stays: VacationCampingStay[]
  travelSegments: TravelSegment[]
  returnSegment: TravelSegment | null
  phases: Map<string, TravelLegPhase>
  /** YYYY-MM-DD (App-Zeitzone). */
  today: string
}

/**
 * Chronologischer Reiseplan: Abfahrt → Anreise → Platz → Weiterfahrt → … → Heimfahrt → Ankunft.
 * Während der Reise steht vor dem ersten nicht erledigten Eintrag eine „Heute“-Markierung.
 */
export function buildTravelTimeline({
  vacation,
  stays,
  travelSegments,
  returnSegment,
  phases,
  today,
}: BuildInput): TimelineItem[] {
  if (stays.length === 0) return []

  const items: TimelineItem[] = []
  const departure = normalizeCalendarDate(getDepartureDate(vacation))
  const lastStay = stays[stays.length - 1]!
  const arrivalHome = normalizeCalendarDate(lastStay.end_datum || vacation.enddatum)

  const legDate = (segment: TravelSegment) =>
    getSegmentTravelDayRange(segment, vacation, stays)?.startYmd ?? null

  const pushLeg = (segment: TravelSegment | null, legType: LegType) => {
    if (!segment) return
    items.push({
      kind: 'leg',
      key: `leg-${segment.id}`,
      legType,
      segment,
      date: legDate(segment),
      phase: phases.get(segment.id) ?? 'future',
    })
  }

  if (departure) {
    items.push({ kind: 'departure', key: 'departure', date: departure, past: departure < today })
  }

  pushLeg(findHomeToFirstStaySegment(travelSegments, stays[0]!.id), 'arrival')

  stays.forEach((stay, index) => {
    const state = getStayTimelineState(stay, today)
    items.push({
      kind: 'stay',
      key: `stay-${stay.id}`,
      stay,
      index,
      state,
      date: stay.start_datum ? normalizeCalendarDate(stay.start_datum) : null,
    })
    const next = stays[index + 1]
    if (!next) return
    if (next.campingplatz.id === stay.campingplatz.id) {
      items.push({ kind: 'same-place', key: `same-${stay.id}`, past: state === 'past' })
    } else {
      pushLeg(findSegmentForStayPair(travelSegments, stay.id, next.id), 'transfer')
    }
  })

  pushLeg(returnSegment, 'return')

  if (arrivalHome) {
    items.push({ kind: 'home-arrival', key: 'home-arrival', date: arrivalHome, past: arrivalHome < today })
  }

  // „Heute“ nur während der Reise (Abfahrt bis Reiseende)
  const tripEnd = normalizeCalendarDate(vacation.enddatum) || arrivalHome
  const tripStart = departure || normalizeCalendarDate(vacation.startdatum)
  if (tripStart && tripEnd && tripStart <= today && today <= tripEnd) {
    const idx = items.findIndex((item) => !isItemPast(item))
    const marker: TimelineItem = { kind: 'today', key: 'today', date: today }
    if (idx === -1) items.push(marker)
    else items.splice(idx, 0, marker)
  }

  return items
}

/** Erster noch nicht beendeter Aufenthalt (läuft gerade oder kommt als Nächstes). */
export function findFocusStayId(stays: VacationCampingStay[], today: string): string | null {
  return stays.find((s) => getStayTimelineState(s, today) !== 'past')?.id ?? null
}
