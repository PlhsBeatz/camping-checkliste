'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ApiResponse } from '@/lib/api-types'
import type { Campingplatz, Rastplatz, Vacation, VacationCampingStay } from '@/lib/db/types'
import { getCachedRoute, getCachedSegmentRoute } from '@/lib/offline-sync'
import { cacheRoute, cacheSegmentRoute } from '@/lib/offline-db'
import {
  type CampingplatzRouteInfo,
  cacheEntryToRouteInfo,
  isDetailHomeRouteComplete,
  isSegmentRouteComplete,
  mergeCampingplatzRouteInfo,
  parseCampingplatzRouteApiData,
  recordRouteFetchAttempt,
  routeFetchKey,
  routeInfoToCacheEntry,
  routeInfoToSegmentCacheEntry,
  segmentCacheEntryToRouteInfo,
  shouldFetchRoute,
} from '@/lib/client-route-info'
import { isUsableRoutePolyline } from '@/lib/route-polyline'
import {
  buildReturnHomeSegment,
  buildVacationSegments,
  findHomeToFirstStaySegment,
  findSegmentForStayPair,
  getTravelLegPhases,
  type TravelLegPhase,
  type TravelSegment,
} from '@/lib/travel-segment'
import type { SegmentRouteMatchOptions } from '@/lib/maps-export'
import {
  getRastplaetzeBySegmentDeduped,
  resolveSegmentRastOpen,
} from '@/components/segment-rast-suggestions'

export type HomeCoords = { lat: number; lng: number; label?: string }

function sanitizeRoutePolyline(encoded: string | null | undefined): string | null {
  return isUsableRoutePolyline(encoded) ? encoded!.trim() : null
}

export function stayLegKey(fromStayId: string, toStayId: string) {
  return `${fromStayId}|${toStayId}`
}

/** Heimatadresse des Nutzers (Start/Ziel von An- und Heimfahrt). */
function useHomeCoords(): HomeCoords | null {
  const [homeCoords, setHomeCoords] = useState<HomeCoords | null>(null)
  useEffect(() => {
    let aborted = false
    void (async () => {
      try {
        const res = await fetch('/api/profile/home-location')
        const data = (await res.json()) as ApiResponse<{
          heimat_adresse: string | null
          heimat_lat: number | null
          heimat_lng: number | null
        }>
        if (aborted) return
        if (data.success && data.data?.heimat_lat != null && data.data.heimat_lng != null) {
          setHomeCoords({
            lat: data.data.heimat_lat,
            lng: data.data.heimat_lng,
            label: data.data.heimat_adresse ?? 'Heimatadresse',
          })
        } else {
          setHomeCoords(null)
        }
      } catch {
        if (!aborted) setHomeCoords(null)
      }
    })()
    return () => {
      aborted = true
    }
  }, [])
  return homeCoords
}

function useRastplaetze(): Rastplatz[] {
  const [rastplaetze, setRastplaetze] = useState<Rastplatz[]>([])
  useEffect(() => {
    void (async () => {
      try {
        const r = await fetch('/api/rastplaetze')
        const j = (await r.json()) as ApiResponse<Rastplatz[]>
        if (j.success && j.data) setRastplaetze(j.data)
      } catch {
        /* ignore */
      }
    })()
  }, [])
  return rastplaetze
}

type Input = {
  userId: string | undefined
  vacation: Vacation | null
  stays: VacationCampingStay[]
  campingplaetze: Campingplatz[]
}

/**
 * Reiseverlauf eines Urlaubs: sortierte Aufenthalte, Fahrtabschnitte (Heimat ↔ Plätze, Platzwechsel),
 * Routeninfos (Offline-Cache, dann begrenzte API-Calls), Rastplätze je Abschnitt und Kartendaten.
 */
export function useVacationTravelPlan({ userId, vacation, stays, campingplaetze }: Input) {
  const homeCoords = useHomeCoords()
  const rastplaetze = useRastplaetze()

  const [routeInfo, setRouteInfo] = useState<Record<string, CampingplatzRouteInfo>>({})
  const routeInfoRef = useRef(routeInfo)
  routeInfoRef.current = routeInfo
  const [segmentRouteInfo, setSegmentRouteInfo] = useState<Record<string, CampingplatzRouteInfo>>({})
  const segmentRouteInfoRef = useRef(segmentRouteInfo)
  segmentRouteInfoRef.current = segmentRouteInfo

  const sortedStays = useMemo(
    () => [...stays].sort((a, b) => (a.sort_index ?? 0) - (b.sort_index ?? 0)),
    [stays]
  )

  const travelSegments = useMemo(
    () => buildVacationSegments(sortedStays, homeCoords),
    [sortedStays, homeCoords]
  )

  const returnHomeSegment = useMemo(() => {
    const lastStay = sortedStays[sortedStays.length - 1]
    if (!homeCoords || !lastStay) return null
    return buildReturnHomeSegment(lastStay, homeCoords)
  }, [sortedStays, homeCoords])

  const travelLegPhases = useMemo(() => {
    if (!vacation) return new Map<string, TravelLegPhase>()
    return getTravelLegPhases(vacation, sortedStays, travelSegments, returnHomeSegment)
  }, [vacation, sortedStays, travelSegments, returnHomeSegment])

  const [segmentRastExpanded, setSegmentRastExpanded] = useState<Record<string, boolean>>({})

  const isRastOpen = useCallback(
    (segmentId: string) =>
      resolveSegmentRastOpen(
        segmentId,
        travelLegPhases.get(segmentId) ?? 'future',
        segmentRastExpanded
      ),
    [travelLegPhases, segmentRastExpanded]
  )

  const toggleSegmentRast = useCallback(
    (segmentId: string) => {
      const phase = travelLegPhases.get(segmentId) ?? 'future'
      setSegmentRastExpanded((prev) => ({
        ...prev,
        [segmentId]: !resolveSegmentRastOpen(segmentId, phase, prev),
      }))
    },
    [travelLegPhases]
  )

  const allTravelSegments = useMemo(() => {
    const list = [...travelSegments]
    if (returnHomeSegment) list.push(returnHomeSegment)
    return list
  }, [travelSegments, returnHomeSegment])

  const segmentRouteMatchBySegmentId = useMemo(() => {
    const map = new Map<string, SegmentRouteMatchOptions>()
    const firstStay = sortedStays[0]
    const lastStay = sortedStays[sortedStays.length - 1]

    if (firstStay) {
      const homeSeg = findHomeToFirstStaySegment(travelSegments, firstStay.id)
      const homeRoute = routeInfo[firstStay.campingplatz.id]
      if (homeSeg && homeRoute) {
        map.set(homeSeg.id, {
          encodedPolyline: sanitizeRoutePolyline(homeRoute.encodedPolyline),
          routeProvider: homeRoute.provider ?? null,
        })
      }
    }

    for (let i = 0; i < sortedStays.length - 1; i++) {
      const fromStay = sortedStays[i]
      const toStay = sortedStays[i + 1]
      if (!fromStay || !toStay || fromStay.campingplatz.id === toStay.campingplatz.id) continue
      const seg = findSegmentForStayPair(travelSegments, fromStay.id, toStay.id)
      const legRoute = segmentRouteInfo[stayLegKey(fromStay.id, toStay.id)]
      if (seg && legRoute) {
        map.set(seg.id, {
          encodedPolyline: sanitizeRoutePolyline(legRoute.encodedPolyline),
          routeProvider: legRoute.provider ?? null,
        })
      }
    }

    if (returnHomeSegment && lastStay) {
      const returnRoute = routeInfo[lastStay.campingplatz.id]
      if (returnRoute) {
        const forwardPolyline = sanitizeRoutePolyline(returnRoute.encodedPolyline)
        const returnPolyline = sanitizeRoutePolyline(returnRoute.returnEncodedPolyline)
        const roundTripSameCamp =
          !!firstStay && firstStay.campingplatz.id === lastStay.campingplatz.id
        const polylines = roundTripSameCamp ? [returnPolyline, forwardPolyline] : [returnPolyline]
        const usable = polylines.filter((p): p is string => !!p)
        if (usable.length > 0) {
          map.set(returnHomeSegment.id, {
            encodedPolyline: usable[0],
            alternateEncodedPolylines: usable.slice(1),
            routeProvider: returnRoute.provider ?? null,
          })
        } else if (returnRoute.provider === 'haversine') {
          map.set(returnHomeSegment.id, { routeProvider: 'haversine' })
        }
      }
    }

    return map
  }, [sortedStays, travelSegments, returnHomeSegment, routeInfo, segmentRouteInfo])

  const rastplaetzeBySegmentId = useMemo(
    () =>
      getRastplaetzeBySegmentDeduped(
        allTravelSegments,
        rastplaetze,
        travelLegPhases,
        segmentRastExpanded,
        segmentRouteMatchBySegmentId
      ),
    [allTravelSegments, rastplaetze, travelLegPhases, segmentRastExpanded, segmentRouteMatchBySegmentId]
  )

  const mapVisibleRastplaetze = useMemo(
    () => [...rastplaetzeBySegmentId.values()].flat(),
    [rastplaetzeBySegmentId]
  )

  const vacationCampingplatzIdsKey = useMemo(
    () => [...new Set(sortedStays.map((s) => s.campingplatz.id))].sort().join(','),
    [sortedStays]
  )

  const campingRouteIdsNeedingFetchKey = useMemo(() => {
    const ids: string[] = []
    for (const cpId of vacationCampingplatzIdsKey.split(',')) {
      if (!cpId) continue
      if (!isDetailHomeRouteComplete(routeInfo[cpId], routeFetchKey('camping', cpId))) ids.push(cpId)
    }
    return ids.join(',')
  }, [vacationCampingplatzIdsKey, routeInfo])

  const stayLegPairs = useMemo(() => {
    const pairs: Array<{ key: string; fromId: string; toId: string }> = []
    for (let i = 0; i < sortedStays.length - 1; i++) {
      const fromStay = sortedStays[i]
      const toStay = sortedStays[i + 1]
      if (!fromStay || !toStay) continue
      const from = fromStay.campingplatz
      const to = toStay.campingplatz
      if (from.id === to.id) continue
      if (!from.lat || !from.lng || !to.lat || !to.lng) continue
      pairs.push({ key: stayLegKey(fromStay.id, toStay.id), fromId: from.id, toId: to.id })
    }
    return pairs
  }, [sortedStays])

  const stayLegPairsKey = useMemo(() => stayLegPairs.map((p) => p.key).join(','), [stayLegPairs])

  const segmentLegKeysNeedingFetch = useMemo(() => {
    const keys: string[] = []
    for (const pair of stayLegPairs) {
      if (!isSegmentRouteComplete(segmentRouteInfo[pair.key], routeFetchKey('segment', pair.key))) {
        keys.push(pair.key)
      }
    }
    return keys
  }, [stayLegPairs, segmentRouteInfo])

  const segmentLegKeysNeedingFetchKey = useMemo(
    () => segmentLegKeysNeedingFetch.join(','),
    [segmentLegKeysNeedingFetch]
  )

  // Heimat↔Campingplatz: zuerst Offline-Cache, dann begrenzte API-Calls
  useEffect(() => {
    if (!userId || !vacationCampingplatzIdsKey) return
    let aborted = false
    void (async () => {
      for (const cpId of vacationCampingplatzIdsKey.split(',')) {
        if (aborted || !cpId) return
        if (isDetailHomeRouteComplete(routeInfoRef.current[cpId], routeFetchKey('camping', cpId))) continue
        const cached = await getCachedRoute(userId, cpId)
        if (!cached || aborted) continue
        setRouteInfo((prev) => ({
          ...prev,
          [cpId]: mergeCampingplatzRouteInfo(prev[cpId], cacheEntryToRouteInfo(cached)),
        }))
      }
    })()
    return () => {
      aborted = true
    }
  }, [userId, vacationCampingplatzIdsKey])

  useEffect(() => {
    if (!userId || !campingRouteIdsNeedingFetchKey || campingplaetze.length === 0) return
    let aborted = false
    const controller = new AbortController()

    const loadRoutes = async () => {
      for (const cpId of campingRouteIdsNeedingFetchKey.split(',')) {
        if (aborted || !cpId) return
        const fetchKey = routeFetchKey('camping', cpId)
        if (!shouldFetchRoute(fetchKey)) continue
        const cp = campingplaetze.find((c) => c.id === cpId)
        if (!cp?.lat || !cp.lng) continue
        recordRouteFetchAttempt(fetchKey)
        try {
          const res = await fetch('/api/routes/campingplatz', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ campingplatzId: cp.id }),
            signal: controller.signal,
          })
          if (!res.ok || aborted) continue
          const data = (await res.json()) as { success?: boolean; data?: unknown }
          const incoming = parseCampingplatzRouteApiData(
            data.data as Parameters<typeof parseCampingplatzRouteApiData>[0]
          )
          if (!data.success || !incoming || aborted) continue
          setRouteInfo((prev) => ({
            ...prev,
            [cp.id]: mergeCampingplatzRouteInfo(prev[cp.id], incoming),
          }))
          try {
            await cacheRoute(userId, routeInfoToCacheEntry(userId, cp.id, incoming))
          } catch (cacheErr) {
            console.warn('cacheRoute failed:', cacheErr)
          }
        } catch {
          if (aborted) return
        }
      }
    }

    void loadRoutes()
    return () => {
      aborted = true
      controller.abort()
    }
  }, [userId, campingplaetze, campingRouteIdsNeedingFetchKey])

  // Segment-Routen: Offline-Cache, dann begrenzte API-Calls
  useEffect(() => {
    if (!stayLegPairsKey) return
    let aborted = false
    void (async () => {
      for (const pair of stayLegPairs) {
        if (aborted) return
        if (isSegmentRouteComplete(segmentRouteInfoRef.current[pair.key], routeFetchKey('segment', pair.key))) {
          continue
        }
        const cached = await getCachedSegmentRoute(pair.fromId, pair.toId)
        if (!cached || aborted) continue
        setSegmentRouteInfo((prev) => ({
          ...prev,
          [pair.key]: mergeCampingplatzRouteInfo(prev[pair.key], segmentCacheEntryToRouteInfo(cached)),
        }))
      }
    })()
    return () => {
      aborted = true
    }
  }, [stayLegPairs, stayLegPairsKey])

  useEffect(() => {
    if (!segmentLegKeysNeedingFetchKey) return
    let aborted = false
    const controller = new AbortController()

    const loadSegments = async () => {
      for (const pair of stayLegPairs) {
        if (aborted) return
        if (!segmentLegKeysNeedingFetch.includes(pair.key)) continue
        const fetchKey = routeFetchKey('segment', pair.key)
        if (!shouldFetchRoute(fetchKey)) continue
        recordRouteFetchAttempt(fetchKey)
        try {
          const res = await fetch('/api/routes/segment', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ fromId: pair.fromId, toId: pair.toId }),
            signal: controller.signal,
          })
          if (!res.ok || aborted) continue
          const data = (await res.json()) as { success?: boolean; data?: unknown }
          const incoming = parseCampingplatzRouteApiData(
            data.data as Parameters<typeof parseCampingplatzRouteApiData>[0]
          )
          if (!data.success || !incoming || aborted) continue
          setSegmentRouteInfo((prev) => ({
            ...prev,
            [pair.key]: mergeCampingplatzRouteInfo(prev[pair.key], incoming),
          }))
          try {
            await cacheSegmentRoute(routeInfoToSegmentCacheEntry(pair.fromId, pair.toId, incoming))
          } catch (cacheErr) {
            console.warn('cacheSegmentRoute failed:', cacheErr)
          }
        } catch {
          if (aborted) return
        }
      }
    }

    void loadSegments()
    return () => {
      aborted = true
      controller.abort()
    }
  }, [stayLegPairs, segmentLegKeysNeedingFetch, segmentLegKeysNeedingFetchKey])

  const mapCampingplaetze = useMemo(
    () =>
      campingplaetze
        .filter((cp) => cp.lat != null && cp.lng != null)
        .map((cp) => ({ id: cp.id, lat: cp.lat!, lng: cp.lng!, name: cp.name })),
    [campingplaetze]
  )

  /** Hin-, Etappen- und Rück-Polylines für die Urlaubs-Übersichtskarte. */
  const mapRoutePolylines = useMemo(() => {
    const out: string[] = []
    const firstStay = sortedStays[0]
    const lastStay = sortedStays[sortedStays.length - 1]
    if (firstStay) {
      const forward = sanitizeRoutePolyline(routeInfo[firstStay.campingplatz.id]?.encodedPolyline)
      if (forward) out.push(forward)
    }
    for (let i = 0; i < sortedStays.length - 1; i++) {
      const fromStay = sortedStays[i]
      const toStay = sortedStays[i + 1]
      if (!fromStay || !toStay || fromStay.campingplatz.id === toStay.campingplatz.id) continue
      const leg = sanitizeRoutePolyline(
        segmentRouteInfo[stayLegKey(fromStay.id, toStay.id)]?.encodedPolyline
      )
      if (leg) out.push(leg)
    }
    if (lastStay) {
      const ret = sanitizeRoutePolyline(routeInfo[lastStay.campingplatz.id]?.returnEncodedPolyline)
      if (ret) out.push(ret)
    }
    return out
  }, [sortedStays, routeInfo, segmentRouteInfo])

  /** Routeninfo (km/Dauer) eines Fahrtabschnitts – An-/Heimfahrt über den Platz, Wechsel über das Stay-Paar. */
  const routeForSegment = useCallback(
    (segment: TravelSegment): CampingplatzRouteInfo | undefined => {
      const pair = /^(.+)-to-(.+)$/.exec(segment.id)
      if (segment.from.kind === 'camping' && segment.to.kind === 'camping' && pair) {
        return segmentRouteInfo[stayLegKey(pair[1]!, pair[2]!)]
      }
      const cpId = segment.to.kind === 'camping' ? segment.to.campingplatzId : segment.from.campingplatzId
      return cpId ? routeInfo[cpId] : undefined
    },
    [routeInfo, segmentRouteInfo]
  )

  return {
    homeCoords,
    rastplaetze,
    sortedStays,
    travelSegments,
    returnHomeSegment,
    travelLegPhases,
    isRastOpen,
    toggleSegmentRast,
    segmentRouteMatchBySegmentId,
    rastplaetzeBySegmentId,
    mapVisibleRastplaetze,
    mapCampingplaetze,
    mapRoutePolylines,
    routeForSegment,
  }
}

export type VacationTravelPlan = ReturnType<typeof useVacationTravelPlan>
