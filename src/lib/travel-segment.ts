import { haversineDistanceKm } from '@/lib/routes'
import {
  getPointPositionOnEncodedPolyline,
  isUsableRoutePolyline,
  ROUTE_POLYLINE_CORRIDOR_KM,
} from '@/lib/route-polyline'
import type { Campingplatz, Vacation, VacationCampingStay } from '@/lib/db/types'
import { normalizeCalendarDate, todayInAppTimezone } from '@/lib/app-timezone'
import { getDepartureDate } from '@/lib/trip-readiness'

export type RoutePoint = {
  lat: number
  lng: number
  label: string
  kind: 'home' | 'camping'
  campingplatzId?: string
}

export type TravelSegment = {
  id: string
  from: RoutePoint
  to: RoutePoint
  label: string
}

/** Abstand eines Punktes zur Geraden zwischen zwei Koordinaten (Cross-Track, km). */
export function crossTrackDistanceKm(
  point: { lat: number; lng: number },
  segStart: { lat: number; lng: number },
  segEnd: { lat: number; lng: number }
): number {
  const d13 = haversineDistanceKm({
    lat1: segStart.lat,
    lng1: segStart.lng,
    lat2: point.lat,
    lng2: point.lng,
  })
  const d12 = haversineDistanceKm({
    lat1: segStart.lat,
    lng1: segStart.lng,
    lat2: segEnd.lat,
    lng2: segEnd.lng,
  })
  if (d12 < 0.001) {
    return d13
  }
  const d23 = haversineDistanceKm({
    lat1: segEnd.lat,
    lng1: segEnd.lng,
    lat2: point.lat,
    lng2: point.lng,
  })
  const a = Math.acos(
    Math.min(
      1,
      Math.max(
        -1,
        (d12 * d12 + d13 * d13 - d23 * d23) / (2 * d12 * d13 || 1)
      )
    )
  )
  return Math.abs(d13 * Math.sin(a))
}

/** Liegt der Punkt im Korridor entlang des Segments (± maxKm)? */
export function isPointInSegmentCorridor(
  point: { lat: number; lng: number },
  segStart: { lat: number; lng: number },
  segEnd: { lat: number; lng: number },
  maxKm = 20
): boolean {
  const cross = crossTrackDistanceKm(point, segStart, segEnd)
  if (cross > maxKm) return false
  const dStart = haversineDistanceKm({
    lat1: segStart.lat,
    lng1: segStart.lng,
    lat2: point.lat,
    lng2: point.lng,
  })
  const dEnd = haversineDistanceKm({
    lat1: segEnd.lat,
    lng1: segEnd.lng,
    lat2: point.lat,
    lng2: point.lng,
  })
  const segLen = haversineDistanceKm({
    lat1: segStart.lat,
    lng1: segStart.lng,
    lat2: segEnd.lat,
    lng2: segEnd.lng,
  })
  return dStart <= segLen + maxKm && dEnd <= segLen + maxKm
}

/**
 * Korridor um die Luftlinie, wenn keine echte Route vorliegt. Autobahnen weichen auf langen Strecken
 * weit von der Luftlinie ab: Mit festen 20 km fiel auf 560 km knapp die Hälfte der Rastanlagen heraus (#215).
 */
export function luftlinienKorridorKm(
  from: { lat: number; lng: number },
  to: { lat: number; lng: number }
): number {
  const km = haversineDistanceKm({ lat1: from.lat, lng1: from.lng, lat2: to.lat, lng2: to.lng })
  return Math.min(80, Math.max(20, km * 0.15))
}

function campingToPoint(cp: Campingplatz): RoutePoint | null {
  if (cp.lat == null || cp.lng == null) return null
  return {
    lat: cp.lat,
    lng: cp.lng,
    label: cp.name,
    kind: 'camping',
    campingplatzId: cp.id,
  }
}

/** Alle Fahrtsegmente eines Urlaubs (Heimat → erster Platz → … → letzter Platz). */
export function buildVacationSegments(
  stays: VacationCampingStay[],
  homeCoords?: { lat: number; lng: number } | null
): TravelSegment[] {
  const sorted = [...stays].sort((a, b) => (a.sort_index ?? 0) - (b.sort_index ?? 0))
  const points: RoutePoint[] = []
  if (homeCoords?.lat != null && homeCoords.lng != null) {
    points.push({
      lat: homeCoords.lat,
      lng: homeCoords.lng,
      label: 'Zuhause',
      kind: 'home',
    })
  }
  for (const stay of sorted) {
    const p = campingToPoint(stay.campingplatz)
    if (p) points.push(p)
  }
  const segments: TravelSegment[] = []
  const hasHome = homeCoords?.lat != null && homeCoords?.lng != null
  for (let i = 0; i < points.length - 1; i++) {
    const from = points[i]!
    const to = points[i + 1]!
    let id: string
    if (from.kind === 'home') {
      id = `home-to-${sorted[0]!.id}`
    } else {
      const fromStayIndex = hasHome ? i - 1 : i
      const toStayIndex = fromStayIndex + 1
      id = `${sorted[fromStayIndex]!.id}-to-${sorted[toStayIndex]!.id}`
    }
    segments.push({
      id,
      from,
      to,
      label: `${from.label} → ${to.label}`,
    })
  }
  return segments
}

/** Alle Fahrtsegmente inkl. Rückweg (für GPS/Reise-Modus). */
export function buildReiseModusSegments(
  stays: VacationCampingStay[],
  homeCoords?: { lat: number; lng: number } | null
): TravelSegment[] {
  const travel = buildVacationSegments(stays, homeCoords)
  const sorted = [...stays].sort((a, b) => (a.sort_index ?? 0) - (b.sort_index ?? 0))
  const lastStay = sorted[sorted.length - 1]
  if (homeCoords?.lat != null && homeCoords.lng != null && lastStay) {
    const ret = buildReturnHomeSegment(lastStay, homeCoords)
    if (ret) return [...travel, ret]
  }
  return travel
}

export type SegmentRoutePolylines = {
  polylines: string[]
  provider?: 'google' | 'haversine' | null
}

export type SegmentPolylineSource = {
  encodedPolyline?: string | null
  returnEncodedPolyline?: string | null
  provider?: 'google' | 'haversine' | null
}

function sanitizePolyline(encoded: string | null | undefined): string | null {
  return isUsableRoutePolyline(encoded) ? encoded!.trim() : null
}

/** Welche Cache-/API-Route gehört zu diesem Fahrtsegment? */
export type TravelSegmentRouteLookup =
  | { kind: 'home'; campingplatzId: string; direction: 'outbound' | 'return' }
  | { kind: 'segment'; fromId: string; toId: string }
  | { kind: 'none' }

export type SegmentRouteMatch = {
  encodedPolyline: string | null
  routeProvider: 'google' | 'haversine' | null
}

export function getTravelSegmentRouteLookup(segment: TravelSegment): TravelSegmentRouteLookup {
  if (isReturnHomeSegment(segment)) {
    const campingplatzId = segment.from.campingplatzId
    return campingplatzId
      ? { kind: 'home', campingplatzId, direction: 'return' }
      : { kind: 'none' }
  }
  if (segment.from.kind === 'home') {
    const campingplatzId = segment.to.campingplatzId
    return campingplatzId
      ? { kind: 'home', campingplatzId, direction: 'outbound' }
      : { kind: 'none' }
  }
  const fromId = segment.from.campingplatzId
  const toId = segment.to.campingplatzId
  if (!fromId || !toId) return { kind: 'none' }
  return { kind: 'segment', fromId, toId }
}

/** Polyline und Provider aus Hin-/Rück- oder Etappen-Cache ableiten. */
export function polylineMatchFromRouteSource(
  lookup: TravelSegmentRouteLookup,
  source: SegmentPolylineSource | null | undefined
): SegmentRouteMatch {
  const fallback: SegmentRouteMatch = {
    encodedPolyline: null,
    routeProvider: 'haversine',
  }
  if (lookup.kind === 'none' || !source) return fallback
  const encoded =
    lookup.kind === 'home' && lookup.direction === 'return'
      ? sanitizePolyline(source.returnEncodedPolyline)
      : sanitizePolyline(source.encodedPolyline)
  if (!encoded) return fallback
  return {
    encodedPolyline: encoded,
    routeProvider: source.provider === 'haversine' ? 'haversine' : 'google',
  }
}

/** Polylines pro Segment-ID für GPS-Matching und Rast-Erfassung. */
export function buildSegmentPolylinesMap(
  stays: VacationCampingStay[],
  homeCoords: { lat: number; lng: number } | null,
  homeRouteByCampingplatzId: Record<string, SegmentPolylineSource>,
  legRouteByStayPairKey: Record<string, SegmentPolylineSource>
): Map<string, SegmentRoutePolylines> {
  const map = new Map<string, SegmentRoutePolylines>()
  const sorted = [...stays].sort((a, b) => (a.sort_index ?? 0) - (b.sort_index ?? 0))
  const firstStay = sorted[0]
  const lastStay = sorted[sorted.length - 1]

  if (firstStay) {
    const homeSegId = `home-to-${firstStay.id}`
    const homeRoute = homeRouteByCampingplatzId[firstStay.campingplatz.id]
    const forward = sanitizePolyline(homeRoute?.encodedPolyline)
    if (forward) {
      map.set(homeSegId, { polylines: [forward], provider: homeRoute?.provider ?? 'google' })
    } else if (homeRoute?.provider === 'haversine') {
      map.set(homeSegId, { polylines: [], provider: 'haversine' })
    }
  }

  for (let i = 0; i < sorted.length - 1; i++) {
    const fromStay = sorted[i]
    const toStay = sorted[i + 1]
    if (!fromStay || !toStay || fromStay.campingplatz.id === toStay.campingplatz.id) continue
    const segId = `${fromStay.id}-to-${toStay.id}`
    const legRoute = legRouteByStayPairKey[`${fromStay.id}|${toStay.id}`]
    const encoded = sanitizePolyline(legRoute?.encodedPolyline)
    if (encoded) {
      map.set(segId, { polylines: [encoded], provider: legRoute?.provider ?? 'google' })
    } else if (legRoute?.provider === 'haversine') {
      map.set(segId, { polylines: [], provider: 'haversine' })
    }
  }

  if (lastStay && homeCoords) {
    const retSegId = `return-home-from-${lastStay.id}`
    const returnRoute = homeRouteByCampingplatzId[lastStay.campingplatz.id]
    const returnPolyline = sanitizePolyline(returnRoute?.returnEncodedPolyline)
    if (returnPolyline) {
      map.set(retSegId, {
        polylines: [returnPolyline],
        provider: returnRoute?.provider ?? 'google',
      })
    } else if (returnRoute?.provider === 'haversine') {
      map.set(retSegId, { polylines: [], provider: 'haversine' })
    }
  }

  void homeCoords
  return map
}

function getBestPolylinePositionOnSegment(
  position: { lat: number; lng: number },
  routePolylines: SegmentRoutePolylines | undefined,
  corridorMaxKm: number
): {
  nearRoute: boolean
  crossTrackKm: number
  alongFromStartKm: number
  alongToEndKm: number
} | null {
  if (!routePolylines?.polylines.length) return null
  let best: {
    nearRoute: boolean
    crossTrackKm: number
    alongFromStartKm: number
    alongToEndKm: number
  } | null = null
  for (const encoded of routePolylines.polylines) {
    const pos = getPointPositionOnEncodedPolyline(position, encoded, corridorMaxKm)
    if (!pos?.nearRoute) continue
    if (!best || pos.crossTrackKm < best.crossTrackKm) {
      best = {
        nearRoute: true,
        crossTrackKm: pos.crossTrackKm,
        alongFromStartKm: pos.alongFromStartKm,
        alongToEndKm: pos.alongToEndKm,
      }
    }
  }
  return best
}

/** Fahrtsegment vom letzten Campingplatz zurück nach Hause. */
export function buildReturnHomeSegment(
  lastStay: VacationCampingStay,
  homeCoords: { lat: number; lng: number }
): TravelSegment | null {
  const from = campingToPoint(lastStay.campingplatz)
  if (!from) return null
  return {
    id: `return-home-from-${lastStay.id}`,
    from,
    to: {
      lat: homeCoords.lat,
      lng: homeCoords.lng,
      label: 'Zuhause',
      kind: 'home',
    },
    label: `${from.label} → Zuhause`,
  }
}

export function isReturnHomeSegment(segment: TravelSegment): boolean {
  return segment.id === 'return-home' || segment.id.startsWith('return-home-from-')
}

/** Fahrtsegment Heimat → erster Aufenthalt. */
export function findHomeToFirstStaySegment(
  travelSegments: TravelSegment[],
  firstStayId: string
): TravelSegment | null {
  return travelSegments.find((s) => s.id === `home-to-${firstStayId}`) ?? null
}

/** Fahrtsegment zwischen zwei aufeinanderfolgenden Aufenthalten (eindeutig auch bei gleichem Campingplatz). */
export function findSegmentForStayPair(
  travelSegments: TravelSegment[],
  fromStayId: string,
  toStayId: string
): TravelSegment | null {
  return travelSegments.find((s) => s.id === `${fromStayId}-to-${toStayId}`) ?? null
}

/** @deprecated Nutze findSegmentForStayPair – Campingplatz-IDs sind bei Wiederholungen nicht eindeutig. */
export function findCampingToCampingSegment(
  travelSegments: TravelSegment[],
  fromCampingplatzId: string,
  toCampingplatzId: string
): TravelSegment | null {
  return (
    travelSegments.find(
      (s) =>
        s.from.campingplatzId === fromCampingplatzId &&
        s.to.campingplatzId === toCampingplatzId
    ) ?? null
  )
}

/** Aktives Segment anhand GPS-Position (nächstes Segment). */
export function findActiveSegment(
  segments: TravelSegment[],
  position: { lat: number; lng: number },
  polylinesBySegmentId?: Map<string, SegmentRoutePolylines>,
  corridorMaxKm = ROUTE_POLYLINE_CORRIDOR_KM
): TravelSegment | null {
  if (segments.length === 0) return null

  if (polylinesBySegmentId && polylinesBySegmentId.size > 0) {
    let best: TravelSegment | null = null
    let bestScore = Infinity
    for (const seg of segments) {
      const routePolylines = polylinesBySegmentId.get(seg.id)
      const polyPos = getBestPolylinePositionOnSegment(position, routePolylines, corridorMaxKm)
      if (polyPos?.nearRoute && polyPos.crossTrackKm < bestScore) {
        bestScore = polyPos.crossTrackKm
        best = seg
        continue
      }
      if (routePolylines?.provider === 'haversine' || routePolylines?.polylines.length === 0) {
        const cross = crossTrackDistanceKm(position, seg.from, seg.to)
        const korridorKm = luftlinienKorridorKm(seg.from, seg.to)
        if (isPointInSegmentCorridor(position, seg.from, seg.to, korridorKm) && cross < bestScore) {
          bestScore = cross
          best = seg
        }
      }
    }
    if (best) return best
  }

  let best: TravelSegment | null = null
  let bestScore = Infinity
  for (const seg of segments) {
    const cross = crossTrackDistanceKm(position, seg.from, seg.to)
    const onCorridor = isPointInSegmentCorridor(
      position,
      seg.from,
      seg.to,
      luftlinienKorridorKm(seg.from, seg.to)
    )
    if (!onCorridor) continue
    if (cross < bestScore) {
      bestScore = cross
      best = seg
    }
  }
  return best
}

/** Liegt Position auf einem Reisesegment des Urlaubs? */
export function isOnVacationRoute(
  segments: TravelSegment[],
  position: { lat: number; lng: number },
  maxKm = 20
): boolean {
  return segments.some((seg) =>
    isPointInSegmentCorridor(position, seg.from, seg.to, maxKm)
  )
}

/** Mindestabstand von Zuhause, bevor „Rast erfassen“ angeboten wird. */
export const RAST_CAPTURE_MIN_KM_FROM_HOME = 15

/** Mindestabstand zum Ziel des aktiven Streckenabschnitts. */
export const RAST_CAPTURE_MIN_KM_TO_DESTINATION = 15

/**
 * Darf das Reise-Rast-Panel angezeigt werden?
 * Nicht zuhause und nicht in den letzten 15 km vor dem Ziel des aktiven Abschnitts.
 * Nutzt echte Routen-Polylines wenn verfügbar (Autobahn-Rastplätze liegen selten auf der Luftlinie).
 */
export function isEligibleForRastCapture(
  position: { lat: number; lng: number },
  activeSegment: TravelSegment | null,
  homeCoords?: { lat: number; lng: number } | null,
  polylinesBySegmentId?: Map<string, SegmentRoutePolylines>,
  straightCorridorMaxKm = activeSegment
    ? luftlinienKorridorKm(activeSegment.from, activeSegment.to)
    : 20,
  polylineCorridorMaxKm = ROUTE_POLYLINE_CORRIDOR_KM
): boolean {
  if (!activeSegment) return false

  const routePolylines = polylinesBySegmentId?.get(activeSegment.id)
  const polyPos = getBestPolylinePositionOnSegment(
    position,
    routePolylines,
    polylineCorridorMaxKm
  )

  if (polyPos?.nearRoute) {
    if (polyPos.alongFromStartKm < RAST_CAPTURE_MIN_KM_FROM_HOME) return false
    if (polyPos.alongToEndKm < RAST_CAPTURE_MIN_KM_TO_DESTINATION) return false
    return true
  }

  if (routePolylines?.polylines.length) {
    return false
  }

  if (
    !isPointInSegmentCorridor(
      position,
      activeSegment.from,
      activeSegment.to,
      straightCorridorMaxKm
    )
  ) {
    return false
  }

  if (homeCoords?.lat != null && homeCoords.lng != null) {
    const distHomeKm = haversineDistanceKm({
      lat1: homeCoords.lat,
      lng1: homeCoords.lng,
      lat2: position.lat,
      lng2: position.lng,
    })
    if (distHomeKm < RAST_CAPTURE_MIN_KM_FROM_HOME) return false
  }

  const distToDestKm = haversineDistanceKm({
    lat1: activeSegment.to.lat,
    lng1: activeSegment.to.lng,
    lat2: position.lat,
    lng2: position.lng,
  })
  if (distToDestKm < RAST_CAPTURE_MIN_KM_TO_DESTINATION) return false

  return true
}

/** Heute ein Reisetag (Abfahrt bis Ende)? */
export function isTravelDayToday(vacation: Vacation, now = new Date()): boolean {
  const today = todayInAppTimezone(now)
  const departure = normalizeCalendarDate(getDepartureDate(vacation))
  const end = normalizeCalendarDate(vacation.enddatum)
  if (!departure || !end) return false
  return today >= departure && today <= end
}

/**
 * Heute eine konkrete Fahrt (Abreise, Platzwechsel, Heimreise).
 * Standtage am Campingplatz zählen nicht – dort soll kein Rast-Vorschlag kommen.
 */
export function isGpsTravelDay(
  vacation: Vacation,
  stays: VacationCampingStay[],
  homeCoords?: { lat: number; lng: number } | null,
  now = new Date()
): boolean {
  if (!isTravelDayToday(vacation, now) || stays.length === 0) return false
  const today = todayInAppTimezone(now)
  const segments = buildReiseModusSegments(stays, homeCoords)
  return segments.some((segment) => {
    const range = getSegmentTravelDayRange(segment, vacation, stays)
    return !!range && today >= range.startYmd && today <= range.endYmd
  })
}

export type TravelLegPhase = 'next' | 'past' | 'future'

function sortedStays(stays: VacationCampingStay[]): VacationCampingStay[] {
  return [...stays].sort((a, b) => (a.sort_index ?? 0) - (b.sort_index ?? 0))
}

/** Streckenabschnitte in der Reihenfolge der Urlaubs-Detailseite. */
export function collectDisplayedTravelSegments(
  stays: VacationCampingStay[],
  travelSegments: TravelSegment[],
  returnSegment: TravelSegment | null
): TravelSegment[] {
  const sorted = sortedStays(stays)
  const result: TravelSegment[] = []

  const firstStay = sorted[0]
  if (firstStay) {
    const homeSeg = findHomeToFirstStaySegment(travelSegments, firstStay.id)
    if (homeSeg) result.push(homeSeg)
  }

  for (let i = 0; i < sorted.length - 1; i++) {
    const fromStay = sorted[i]!
    const toStay = sorted[i + 1]!
    if (fromStay.campingplatz.id === toStay.campingplatz.id) continue
    const seg = findSegmentForStayPair(travelSegments, fromStay.id, toStay.id)
    if (seg) result.push(seg)
  }

  if (returnSegment) result.push(returnSegment)

  return result
}

/**
 * Kalendertage, an denen dieses Segment eine echte Fahrt ist
 * (Abfahrt bis Ankunft, Platzwechsel, Heimreise).
 */
export function getSegmentTravelDayRange(
  segment: TravelSegment,
  vacation: Vacation,
  stays: VacationCampingStay[]
): { startYmd: string; endYmd: string } | null {
  const sorted = sortedStays(stays)

  if (isReturnHomeSegment(segment)) {
    const lastStayId = segment.id.startsWith('return-home-from-')
      ? segment.id.slice('return-home-from-'.length)
      : null
    const lastStay =
      (lastStayId ? sorted.find((s) => s.id === lastStayId) : null) ??
      sorted[sorted.length - 1]
    const endDate = normalizeCalendarDate(lastStay?.end_datum || vacation.enddatum)
    if (!endDate) return null
    return { startYmd: endDate, endYmd: endDate }
  }

  if (segment.from.kind === 'home') {
    const homeStayId = segment.id.startsWith('home-to-')
      ? segment.id.slice('home-to-'.length)
      : null
    const firstStay =
      (homeStayId ? sorted.find((s) => s.id === homeStayId) : null) ?? sorted[0]
    const arrival = firstStay?.start_datum
      ? normalizeCalendarDate(firstStay.start_datum)
      : ''
    const departure = normalizeCalendarDate(getDepartureDate(vacation))
    const endYmd = arrival || departure
    const startYmd = departure || arrival
    if (!startYmd || !endYmd) return null
    return startYmd <= endYmd
      ? { startYmd, endYmd }
      : { startYmd: endYmd, endYmd: startYmd }
  }

  const stayPairMatch = /^(.+)-to-(.+)$/.exec(segment.id)
  const toStay = stayPairMatch
    ? sorted.find((s) => s.id === stayPairMatch[2])
    : sorted.find((s) => s.campingplatz.id === segment.to.campingplatzId)
  const arrival = toStay?.start_datum ? normalizeCalendarDate(toStay.start_datum) : ''
  if (!arrival) return null
  return { startYmd: arrival, endYmd: arrival }
}

function isTravelSegmentPast(
  segment: TravelSegment,
  vacation: Vacation,
  stays: VacationCampingStay[],
  today: string
): boolean {
  const range = getSegmentTravelDayRange(segment, vacation, stays)
  if (!range) return false
  return today > range.endYmd
}

/** Phase pro Streckenabschnitt: nächster offen, vergangene und spätere zugeklappt. */
export function getTravelLegPhases(
  vacation: Vacation,
  stays: VacationCampingStay[],
  travelSegments: TravelSegment[],
  returnSegment: TravelSegment | null,
  now = new Date()
): Map<string, TravelLegPhase> {
  const today = todayInAppTimezone(now)
  const displayed = collectDisplayedTravelSegments(stays, travelSegments, returnSegment)
  const phases = new Map<string, TravelLegPhase>()

  let nextAssigned = false
  for (const segment of displayed) {
    const isPast = isTravelSegmentPast(segment, vacation, stays, today)
    if (isPast) {
      phases.set(segment.id, 'past')
    } else if (!nextAssigned) {
      phases.set(segment.id, 'next')
      nextAssigned = true
    } else {
      phases.set(segment.id, 'future')
    }
  }

  return phases
}
