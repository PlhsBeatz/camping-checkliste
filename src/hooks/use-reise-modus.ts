'use client'

import { useEffect, useMemo, useState } from 'react'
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
import { protokolliere } from '@/lib/reise-protokoll-speicher'
import {
  istBrauchbar,
  LEERER_HALT_ZUSTAND,
  nachPause,
  pruefeStille,
  verarbeiteMessung,
  type Halt,
  type HaltZustand,
} from '@/lib/halt-erkennung'
import {
  DEFAULT_REISE_GPS_MODE,
  isReiseFeatureActive,
  isReiseGpsActive,
  type ReiseGpsMode,
} from '@/lib/reise-gps-settings'

const TAKT_MS = 2500
/** Größerer Abstand zwischen zwei Takten: Die App lag im Hintergrund */
const PAUSE_MS = 15_000
const MAX_ALTER_MS = 30_000

/** Letzte Messung des Geräts, auch wenn sie zu ungenau war (Diagnose) */
export type GpsMessung = { t: number | null; genauigkeitM: number | null; tempo: number | null }
const KEINE_MESSUNG: GpsMessung = { t: null, genauigkeitM: null, tempo: null }

export type ReiseModusState = {
  /** GPS läuft gerade (Profil-Einstellung angewendet) */
  enabled: boolean
  /** Reise-Features (Hinweise, Panel) aktiv */
  featureActive: boolean
  gpsMode: ReiseGpsMode
  position: { lat: number; lng: number } | null
  isStationary: boolean
  /** Erkannter Halt (Ort bleibt fest, während die Position wandert) */
  halt: Halt | null
  messung: GpsMessung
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

export function useReiseModus(
  vacations: Vacation[],
  stays: VacationCampingStay[],
  homeCoords: { lat: number; lng: number } | null,
  gpsMode: ReiseGpsMode = DEFAULT_REISE_GPS_MODE,
  polylinesBySegmentId?: Map<string, SegmentRoutePolylines>
): ReiseModusState {
  const [position, setPosition] = useState<{ lat: number; lng: number } | null>(null)
  const [halt, setHalt] = useState<Halt | null>(null)
  const [messung, setMessung] = useState<GpsMessung>(KEINE_MESSUNG)
  const [gpsError, setGpsError] = useState<string | null>(null)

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

  // Am Halt zählt dessen fester Ort, nicht die springende Position
  const ort = position && halt?.bestaetigt ? halt : position
  const activeSegment = ort
    ? findActiveSegment(segments, ort, polylinesBySegmentId)
    : null
  const onRoute = ort
    ? activeSegment != null || isOnVacationRoute(segments, ort)
    : false
  const canCaptureRast = ort
    ? isEligibleForRastCapture(
        ort,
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
    const leeren = () => {
      setPosition(null)
      setHalt(null)
      setMessung(KEINE_MESSUNG)
    }
    if (!gpsActive) {
      leeren()
      setGpsError(null)
      return
    }
    if (!navigator.geolocation) {
      setGpsError('GPS nicht verfügbar')
      return
    }

    let zustand: HaltZustand = LEERER_HALT_ZUSTAND
    let watchId: number | null = null
    let letzterTakt = Date.now()
    let verborgenSeit: number | null = document.visibilityState === 'hidden' ? Date.now() : null

    const setze = (naechster: HaltZustand) => {
      zustand = naechster
      setHalt(naechster.halt)
    }

    const beiMessung = (pos: GeolocationPosition) => {
      const t = Date.now()
      if (t - letzterTakt > PAUSE_MS) {
        neuStarten()
        return
      }
      // Zwischengespeicherte Position von vorhin – sagt nichts über den jetzigen Ort
      const alter = t - pos.timestamp
      const zuAlt = alter > MAX_ALTER_MS && alter < 24 * 60 * 60 * 1000

      const { latitude: lat, longitude: lng, accuracy, speed } = pos.coords
      const m = { lat, lng, t, genauigkeitM: accuracy ?? null, tempo: speed ?? null }
      const verworfen = zuAlt ? 'alt' : istBrauchbar(m) ? undefined : 'ungenau'
      protokolliere({
        typ: 'gps',
        lat,
        lng,
        genauigkeitM: m.genauigkeitM,
        tempo: m.tempo,
        alterMs: Math.round(alter),
        ...(verworfen ? { verworfen } : {}),
      })
      if (zuAlt) return
      setGpsError(null)
      setMessung({ t, genauigkeitM: m.genauigkeitM, tempo: m.tempo })
      if (verworfen) return
      setPosition({ lat, lng })
      cacheLastPosition(lat, lng).catch(() => {})
      setze(verarbeiteMessung(zustand, m))
    }

    const beiFehler = (err: GeolocationPositionError) => {
      protokolliere({ typ: 'gpsFehler', code: err.code })
      if (err.code !== 1) {
        // Kurzer Aussetzer (Gebäude, Tunnel): Ein erkannter Halt bleibt bestehen
        setGpsError('Standortfehler')
        return
      }
      setGpsError('Standort verweigert')
      setPosition(null)
      setze(LEERER_HALT_ZUSTAND)
    }

    const starten = () => {
      watchId = navigator.geolocation.watchPosition(beiMessung, beiFehler, {
        enableHighAccuracy: true,
        maximumAge: 5000,
        timeout: 20000,
      })
    }
    const stoppen = () => {
      if (watchId != null) navigator.geolocation.clearWatch(watchId)
      watchId = null
    }

    /** Zurück aus dem Hintergrund: alte Position verwerfen, Ortung frisch starten */
    const neuStarten = () => {
      letzterTakt = Date.now()
      protokolliere({ typ: 'pause' })
      stoppen()
      setPosition(null)
      setMessung(KEINE_MESSUNG)
      setze(nachPause(zustand))
      starten()
    }

    const beiSichtbarkeit = () => {
      if (document.visibilityState === 'hidden') {
        verborgenSeit = Date.now()
        return
      }
      const pause = verborgenSeit != null && Date.now() - verborgenSeit > 5000
      verborgenSeit = null
      if (pause) neuStarten()
    }

    // Eingefrorene Seiten melden sich nicht immer per visibilitychange – der Taktabstand verrät die Pause
    const takt = window.setInterval(() => {
      const jetzt = Date.now()
      if (jetzt - letzterTakt > PAUSE_MS) {
        neuStarten()
        return
      }
      letzterTakt = jetzt
      setze(pruefeStille(zustand, jetzt))
    }, TAKT_MS)

    starten()
    document.addEventListener('visibilitychange', beiSichtbarkeit)
    return () => {
      stoppen()
      window.clearInterval(takt)
      document.removeEventListener('visibilitychange', beiSichtbarkeit)
      leeren()
    }
  }, [gpsActive])

  return {
    enabled: gpsActive,
    featureActive,
    gpsMode,
    position,
    isStationary: halt?.bestaetigt ?? false,
    halt,
    messung,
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
