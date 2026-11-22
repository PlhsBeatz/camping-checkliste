'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import type { Vacation, VacationCampingStay } from '@/lib/db/types'
import { findRelevantVacation, getTripPhase } from '@/lib/trip-readiness'
import {
  buildReiseModusSegments,
  findActiveSegment,
  isEligibleForRastCapture,
  isOnVacationRoute,
  isGpsTravelDay,
  type SegmentRoutePolylines,
  type TravelSegment,
} from '@/lib/travel-segment'
import { cacheLastPosition } from '@/lib/offline-db'
import { haversineDistanceKm } from '@/lib/routes'
import {
  DEFAULT_REISE_GPS_MODE,
  isReiseFeatureActive,
  isReiseGpsActive,
  type ReiseGpsMode,
} from '@/lib/reise-gps-settings'

const STATIONARY_DWELL_MS = 45_000
const STATIONARY_MAX_SPEED_MS = 1.0
/** GPS am Rastplatz springt oft 30–60 m. Enger Wert setzt die Verweildauer immer wieder zurück. */
const STATIONARY_MAX_DRIFT_M = 80
const POSITION_HISTORY_MAX = 20

export type ReiseModusState = {
  /** GPS läuft gerade (Profil-Einstellung angewendet) */
  enabled: boolean
  /** Reise-Features (Hinweise, Panel) aktiv */
  featureActive: boolean
  gpsMode: ReiseGpsMode
  position: { lat: number; lng: number } | null
  isStationary: boolean
  gpsError: string | null
  relevantVacation: Vacation | null
  tripPhase: ReturnType<typeof getTripPhase> | null
  segments: TravelSegment[]
  activeSegment: TravelSegment | null
  onRoute: boolean
  /** Rast-Panel: auf Route, aber nicht zuhause und nicht kurz vor dem Ziel */
  canCaptureRast: boolean
  isTravelContext: boolean
}

function distanceMeters(
  a: { lat: number; lng: number },
  b: { lat: number; lng: number }
): number {
  return haversineDistanceKm({ lat1: a.lat, lng1: a.lng, lat2: b.lat, lng2: b.lng }) * 1000
}

export function useReiseModus(
  vacations: Vacation[],
  stays: VacationCampingStay[],
  homeCoords: { lat: number; lng: number } | null,
  gpsMode: ReiseGpsMode = DEFAULT_REISE_GPS_MODE,
  polylinesBySegmentId?: Map<string, SegmentRoutePolylines>
): ReiseModusState {
  const [position, setPosition] = useState<{ lat: number; lng: number } | null>(null)
  const [isStationary, setIsStationary] = useState(false)
  const [gpsError, setGpsError] = useState<string | null>(null)
  const historyRef = useRef<Array<{ lat: number; lng: number; t: number; speed: number | null }>>(
    []
  )
  const dwellAnchorRef = useRef<{ lat: number; lng: number; since: number } | null>(null)

  const relevantVacation = findRelevantVacation(vacations)
  const tripPhase = relevantVacation ? getTripPhase(relevantVacation) : null
  const isTravelContext =
    !!relevantVacation &&
    !!tripPhase &&
    (tripPhase === 'on_trip' || tripPhase === 'departure_day') &&
    isGpsTravelDay(relevantVacation, stays, homeCoords)

  const segments =
    relevantVacation && stays.length > 0
      ? buildReiseModusSegments(stays, homeCoords)
      : []

  const activeSegment = position
    ? findActiveSegment(segments, position, polylinesBySegmentId)
    : null
  const onRoute = position
    ? activeSegment != null || isOnVacationRoute(segments, position)
    : false
  const canCaptureRast = position
    ? isEligibleForRastCapture(
        position,
        activeSegment,
        homeCoords,
        polylinesBySegmentId
      )
    : false

  const gpsActive = useMemo(
    () => isReiseGpsActive(gpsMode, isTravelContext),
    [gpsMode, isTravelContext]
  )
  const featureActive = useMemo(
    () => isReiseFeatureActive(gpsMode, isTravelContext),
    [gpsMode, isTravelContext]
  )

  useEffect(() => {
    if (!gpsActive) {
      setIsStationary(false)
      setGpsError(null)
      dwellAnchorRef.current = null
      return
    }
    if (!navigator.geolocation) {
      setGpsError('GPS nicht verfügbar')
      return
    }

    const evaluateStationary = (next: { lat: number; lng: number }, t: number, speed: number | null) => {
      const anchor = dwellAnchorRef.current
      if (!anchor || distanceMeters(anchor, next) > STATIONARY_MAX_DRIFT_M) {
        dwellAnchorRef.current = { lat: next.lat, lng: next.lng, since: t }
        setIsStationary(false)
        return
      }

      const hist = historyRef.current
      hist.push({ ...next, t, speed })
      if (hist.length > POSITION_HISTORY_MAX) hist.shift()

      const cutoff = t - STATIONARY_DWELL_MS
      const recent = hist.filter((h) => h.t >= cutoff)

      const speeds = recent
        .map((h) => h.speed)
        .filter((s): s is number => s != null && !Number.isNaN(s))
      const avgSpeed =
        speeds.length > 0 ? speeds.reduce((a, b) => a + b, 0) / speeds.length : null
      const slowByGps = avgSpeed != null && avgSpeed < STATIONARY_MAX_SPEED_MS

      const dwellMs = t - anchor.since
      const slowByDwell = dwellMs >= STATIONARY_DWELL_MS

      setIsStationary(slowByGps || slowByDwell)
    }

    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        const next = { lat: pos.coords.latitude, lng: pos.coords.longitude }
        const speed = pos.coords.speed
        const t = Date.now()
        setPosition(next)
        setGpsError(null)
        cacheLastPosition(next.lat, next.lng).catch(() => {})
        evaluateStationary(next, t, speed ?? null)
      },
      (err) => {
        if (err.code === 1) setGpsError('Standort verweigert')
        else setGpsError('Standortfehler')
        setIsStationary(false)
      },
      { enableHighAccuracy: true, maximumAge: 15000, timeout: 20000 }
    )

    /** DevTools-/Simulator-Standort feuert selten – Verweildauer trotzdem prüfen. */
    const dwellTimer = window.setInterval(() => {
      const anchor = dwellAnchorRef.current
      if (!anchor) return
      if (Date.now() - anchor.since >= STATIONARY_DWELL_MS) {
        setIsStationary(true)
      }
    }, 5000)

    return () => {
      navigator.geolocation.clearWatch(watchId)
      window.clearInterval(dwellTimer)
      historyRef.current = []
      dwellAnchorRef.current = null
    }
  }, [gpsActive])

  return {
    enabled: gpsActive,
    featureActive,
    gpsMode,
    position,
    isStationary,
    gpsError,
    relevantVacation,
    tripPhase,
    segments,
    activeSegment,
    onRoute,
    canCaptureRast,
    isTravelContext,
  }
}
