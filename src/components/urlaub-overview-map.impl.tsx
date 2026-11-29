'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { ResponsiveModal } from '@/components/ui/responsive-modal'
import { cn } from '@/lib/utils'
import {
  createMapPinIcon,
  MAP_PIN_HEIGHT,
  MAP_PIN_WIDTH,
  type MapPinColor,
  type MapPinSymbol,
} from '@/lib/map-pin-icon'
import { BRAND_GREEN_RGB, BRAND_ORANGE_RGB } from '@/lib/brand-colors'
import { decodeGooglePolyline } from '@/lib/route-polyline'
import { useIsMobile } from '@/hooks/use-mobile'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'

const DE_OSM_TILE_URL = 'https://{s}.tile.openstreetmap.de/tiles/osmde/{z}/{x}/{y}.png'
const MAP_ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> ' +
  '&copy; <a href="https://www.openstreetmap.de/faq.html">FOSSGIS</a>'

type MapPoint = {
  id: string
  lat: number
  lng: number
  label: string
  kind: 'home' | 'camping' | 'rast'
  bewertung?: 'empfehlung' | 'no_go'
  /** Ausgewählter Campingplatz – größer, mit orangem Rand */
  highlight?: boolean
}

type FitOptions = {
  /** Zusätzlicher Pixelrand über das für die Pin-Größe nötige Minimum hinaus. */
  edgePad: number
  maxZoom: number
}

type RouteLatLng = [number, number]

const EMPTY_PATHS: RouteLatLng[][] = []

/** Zusätzlicher Kontext unterhalb des untersten Pins (Anker = Spitze unten). */
const PIN_BOTTOM_CONTEXT = 24

/** Korrigiert vertauschte lat/lng (lat muss in [-90, 90] liegen). */
function normalizeCoords(lat: number, lng: number): { lat: number; lng: number } {
  if (Math.abs(lat) > 90 && Math.abs(lng) <= 90) {
    return { lat: lng, lng: lat }
  }
  return { lat, lng }
}

function pinStyleForPoint(p: MapPoint): { color: MapPinColor; symbol: MapPinSymbol } {
  if (p.kind === 'home') return { color: 'brand-orange', symbol: 'home' }
  if (p.kind === 'camping') return { color: 'primary', symbol: 'camping' }
  if (p.bewertung === 'no_go') return { color: 'destructive', symbol: 'thumbsDown' }
  return { color: 'accent', symbol: 'thumbsUp' }
}

function addGermanTileLayer(map: L.Map) {
  return L.tileLayer(DE_OSM_TILE_URL, {
    attribution: MAP_ATTRIBUTION,
    subdomains: 'abc',
    maxZoom: 19,
  }).addTo(map)
}

function decodeRoutePaths(encodedPolylines: string[]): RouteLatLng[][] {
  const paths: RouteLatLng[][] = []
  for (const encoded of encodedPolylines) {
    try {
      const decoded = decodeGooglePolyline(encoded)
      if (decoded.length < 2) continue
      paths.push(decoded.map((p) => [p.lat, p.lng] as RouteLatLng))
    } catch {
      /* ungültige Polyline überspringen */
    }
  }
  return paths
}

function addRoutePolylines(map: L.Map, paths: RouteLatLng[][]) {
  for (const latlngs of paths) {
    // Heller Halo + Brand-Grün: lesbar auf OSM-Kacheln
    L.polyline(latlngs, {
      color: 'rgba(255,255,255,.9)',
      weight: 6,
      opacity: 0.85,
      interactive: false,
      lineCap: 'round',
      lineJoin: 'round',
    }).addTo(map)
    L.polyline(latlngs, {
      color: BRAND_GREEN_RGB,
      weight: 3.5,
      opacity: 0.92,
      interactive: false,
      lineCap: 'round',
      lineJoin: 'round',
    }).addTo(map)
  }
}

/** Ausgewählter Fahrtabschnitt: breiter, orange über der normalen Route. */
function addHighlightPolylines(map: L.Map, paths: RouteLatLng[][]) {
  for (const latlngs of paths) {
    L.polyline(latlngs, {
      color: 'rgba(255,255,255,.95)',
      weight: 9,
      opacity: 0.9,
      interactive: false,
      lineCap: 'round',
      lineJoin: 'round',
    }).addTo(map)
    L.polyline(latlngs, {
      color: BRAND_ORANGE_RGB,
      weight: 5,
      opacity: 0.95,
      interactive: false,
      lineCap: 'round',
      lineJoin: 'round',
    }).addTo(map)
  }
}

function fitMapToContent(
  map: L.Map,
  points: MapPoint[],
  routePaths: RouteLatLng[][],
  options: FitOptions
) {
  const coords: RouteLatLng[] = [
    ...points.map((p) => [p.lat, p.lng] as RouteLatLng),
    ...routePaths.flat(),
  ]
  if (coords.length === 0) return

  map.invalidateSize({ animate: false })

  if (coords.length === 1) {
    const only = coords[0]!
    map.setView(only, Math.min(11, options.maxZoom), { animate: false })
    return
  }

  const bounds = L.latLngBounds(coords)
  // Knappes, asymmetrisches Padding: nur so viel Rand, dass die Pins nicht abgeschnitten
  // werden (Anker unten → Korpus ragt nach oben, halbe Breite zu den Seiten). So füllen
  // die Markierungen den Ausschnitt möglichst aus und liegen eher am Rand statt mittig.
  const padX = Math.round(MAP_PIN_WIDTH / 2) + options.edgePad
  map.fitBounds(bounds, {
    paddingTopLeft: [padX, MAP_PIN_HEIGHT + options.edgePad],
    paddingBottomRight: [padX, options.edgePad + PIN_BOTTOM_CONTEXT],
    maxZoom: options.maxZoom,
    animate: false,
  })
}

function whenContainerReady(el: HTMLElement, onReady: () => void) {
  const run = () => {
    if (el.offsetWidth > 0 && el.offsetHeight > 0) {
      onReady()
      return true
    }
    return false
  }

  if (run()) return () => {}

  const observer = new ResizeObserver(() => {
    if (run()) observer.disconnect()
  })
  observer.observe(el)

  const timeout = window.setTimeout(() => {
    run()
    observer.disconnect()
  }, 500)

  return () => {
    observer.disconnect()
    window.clearTimeout(timeout)
  }
}

function UrlaubLeafletMap({
  points,
  routePaths,
  highlightPaths = EMPTY_PATHS,
  focusCoords,
  interactive,
  className,
  mapKey,
}: {
  points: MapPoint[]
  routePaths: RouteLatLng[][]
  highlightPaths?: RouteLatLng[][]
  /** Ausschnitt auf diese Koordinaten (+ Hervorhebung) statt auf alles */
  focusCoords?: RouteLatLng[]
  interactive: boolean
  className?: string
  mapKey: string
}) {
  const containerRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<L.Map | null>(null)

  useEffect(() => {
    const el = containerRef.current
    if (!el || (points.length === 0 && routePaths.length === 0)) return

    let disposed = false
    let cleanupReady = () => {}
    let refitTimers: (() => void) | null = null

    const fitOptions: FitOptions = interactive
      ? { edgePad: 24, maxZoom: 14 }
      : { edgePad: 18, maxZoom: 13 }

    const scheduleRefit = () => {
      refitTimers?.()
      const refit = () => {
        if (!mapRef.current || disposed) return
        if (focusCoords && focusCoords.length > 0) {
          const focusPoints: MapPoint[] = focusCoords.map(([lat, lng], i) => ({
            id: `focus-${i}`,
            lat,
            lng,
            label: '',
            kind: 'camping',
          }))
          fitMapToContent(mapRef.current, focusPoints, highlightPaths, fitOptions)
        } else {
          fitMapToContent(mapRef.current, points, routePaths, fitOptions)
        }
      }
      refit()
      const t1 = requestAnimationFrame(refit)
      const t2 = window.setTimeout(refit, 150)
      const t3 = window.setTimeout(refit, interactive ? 450 : 320)
      refitTimers = () => {
        cancelAnimationFrame(t1)
        window.clearTimeout(t2)
        window.clearTimeout(t3)
      }
    }

    const initMap = () => {
      if (disposed || !containerRef.current) return

      refitTimers?.()
      if (mapRef.current) {
        mapRef.current.remove()
        mapRef.current = null
      }

      const map = L.map(containerRef.current, {
        zoomControl: interactive,
        attributionControl: true,
        dragging: interactive,
        touchZoom: interactive,
        doubleClickZoom: interactive,
        scrollWheelZoom: interactive,
        boxZoom: interactive,
        keyboard: interactive,
      })
      map.getContainer().classList.add('urlaub-leaflet-map')

      map.attributionControl?.setPrefix('')

      addGermanTileLayer(map)
      addRoutePolylines(map, routePaths)
      addHighlightPolylines(map, highlightPaths)

      for (const p of points) {
        L.marker([p.lat, p.lng], {
          icon: createMapPinIcon({ ...pinStyleForPoint(p), highlight: p.highlight }),
          title: p.label,
          zIndexOffset: p.highlight ? 300 : p.kind === 'rast' ? 100 : p.kind === 'home' ? 200 : 150,
        }).addTo(map)
      }

      scheduleRefit()

      if (!interactive) {
        map.dragging.disable()
        map.touchZoom.disable()
        map.doubleClickZoom.disable()
        map.scrollWheelZoom.disable()
        map.boxZoom.disable()
        map.keyboard.disable()
      }

      mapRef.current = map
    }

    cleanupReady = whenContainerReady(el, initMap)

    return () => {
      disposed = true
      cleanupReady()
      refitTimers?.()
      if (mapRef.current) {
        mapRef.current.remove()
        mapRef.current = null
      }
    }
    // highlightPaths/focusCoords stecken im mapKey (Neuaufbau bei Änderung)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [points, routePaths, interactive, mapKey])

  return (
    <div
      ref={containerRef}
      className={cn('h-full w-full min-h-[160px] bg-muted', className)}
    />
  )
}

function MapPreviewFrame({
  points,
  routePaths,
  routesKey,
  highlightPaths,
  focusCoords,
  highlightKey,
  onOpenInteractive,
  previewLabel,
  hidden,
  frameClassName,
}: {
  points: MapPoint[]
  routePaths: RouteLatLng[][]
  routesKey: string
  highlightPaths: RouteLatLng[][]
  focusCoords?: RouteLatLng[]
  highlightKey: string
  onOpenInteractive: () => void
  previewLabel: string
  hidden?: boolean
  frameClassName?: string
}) {
  const pointsKey = points.map((p) => (p.highlight ? `*${p.id}` : p.id)).join('-')
  const mapKey = `preview-${pointsKey}-${routesKey}-${highlightKey}`

  return (
    <div
      className={cn(
        'urlaub-map-root w-full',
        frameClassName ? 'mx-0' : 'max-md:-mx-4 max-md:w-[calc(100%+2rem)] md:mx-0 md:w-full'
      )}
    >
      <div
        className={cn(
          'map-embed relative z-0 block w-full overflow-hidden border border-subtle bg-muted shadow-sm',
          frameClassName ?? 'aspect-[2/1] max-md:rounded-none md:aspect-[3/1] md:rounded-xl',
          hidden && 'invisible'
        )}
      >
        <UrlaubLeafletMap
          key={mapKey}
          mapKey={mapKey}
          points={points}
          routePaths={routePaths}
          highlightPaths={highlightPaths}
          focusCoords={focusCoords}
          interactive={false}
          className="absolute inset-0"
        />
        <button
          type="button"
          onClick={onOpenInteractive}
          className={cn(
            'absolute inset-0 z-10 cursor-pointer border-0 bg-transparent p-0 text-left outline-none',
            'transition-opacity hover:bg-black/[0.03] focus-visible:ring-2 focus-visible:ring-primary/35 focus-visible:ring-offset-2 focus-visible:ring-offset-background'
          )}
          aria-label={previewLabel}
        >
          <span
            className="pointer-events-none absolute bottom-2 right-2 rounded-md bg-black/55 px-2 py-1 text-[10px] font-medium text-white opacity-95 md:text-xs"
            aria-hidden
          >
            Antippen · interaktiv
          </span>
        </button>
      </div>
    </div>
  )
}

export type UrlaubOverviewMapRastplatz = {
  id: string
  lat: number
  lng: number
  name: string
  bewertung: 'empfehlung' | 'no_go'
}

export type UrlaubOverviewMapProps = {
  home: { lat: number; lng: number; label?: string } | null
  campingplaetze: { id: string; lat: number; lng: number; name: string }[]
  rastplaetze?: UrlaubOverviewMapRastplatz[]
  /** Google-encoded Polylines (Hin, Etappen, Rück) für die Fahrstrecke. */
  routePolylines?: string[]
  title?: string
  /** Ausgewählter Campingplatz (orange Pin) */
  highlightCampingplatzId?: string | null
  /** Ausgewählter Fahrtabschnitt (orange Linie) */
  highlightRoutePolylines?: string[]
  /** Kartenausschnitt auf diese Punkte (z. B. Start/Ziel des gewählten Abschnitts) */
  focusPoints?: { lat: number; lng: number }[]
  /** Eigene Größe/Rundung der Vorschau statt des Standard-Seitenverhältnisses */
  frameClassName?: string
}

export function UrlaubOverviewMap({
  home,
  campingplaetze,
  rastplaetze = [],
  routePolylines = [],
  title,
  highlightCampingplatzId = null,
  highlightRoutePolylines,
  focusPoints,
  frameClassName,
}: UrlaubOverviewMapProps) {
  const [interactiveOpen, setInteractiveOpen] = useState(false)
  const isMobile = useIsMobile()

  const basePoints: MapPoint[] = useMemo(() => {
    const list: MapPoint[] = []
    if (home) {
      const { lat, lng } = normalizeCoords(home.lat, home.lng)
      list.push({
        id: 'home',
        lat,
        lng,
        label: home.label ?? 'Heimatadresse',
        kind: 'home',
      })
    }
    for (const cp of campingplaetze) {
      const { lat, lng } = normalizeCoords(cp.lat, cp.lng)
      list.push({
        id: cp.id,
        lat,
        lng,
        label: cp.name,
        kind: 'camping',
        highlight: cp.id === highlightCampingplatzId,
      })
    }
    return list
  }, [home, campingplaetze, highlightCampingplatzId])

  const rastPoints: MapPoint[] = useMemo(() => {
    return rastplaetze.map((r) => {
      const { lat, lng } = normalizeCoords(r.lat, r.lng)
      return {
        id: `rast-${r.id}`,
        lat,
        lng,
        label: r.name,
        kind: 'rast' as const,
        bewertung: r.bewertung,
      }
    })
  }, [rastplaetze])

  // Smartphone-Vorschau: nur Zuhause + Campingplätze (+ Route). Großansicht und PC: inkl. Rastplätze.
  const previewPoints = useMemo(
    () => (isMobile ? basePoints : [...basePoints, ...rastPoints]),
    [isMobile, basePoints, rastPoints]
  )
  const interactivePoints = useMemo(
    () => [...basePoints, ...rastPoints],
    [basePoints, rastPoints]
  )

  const routePaths = useMemo(() => decodeRoutePaths(routePolylines), [routePolylines])
  const routesKey = useMemo(
    () => routePolylines.map((p) => `${p.length}:${p.slice(0, 24)}`).join('|'),
    [routePolylines]
  )
  const highlightPaths = useMemo(
    () => decodeRoutePaths(highlightRoutePolylines ?? []),
    [highlightRoutePolylines]
  )
  const focusCoords = useMemo(
    () =>
      focusPoints && focusPoints.length > 0
        ? focusPoints.map((p) => {
            const n = normalizeCoords(p.lat, p.lng)
            return [n.lat, n.lng] as RouteLatLng
          })
        : undefined,
    [focusPoints]
  )
  const highlightKey = useMemo(
    () =>
      [
        (highlightRoutePolylines ?? []).map((p) => `${p.length}:${p.slice(0, 16)}`).join('|'),
        (focusCoords ?? []).map((c) => c.join(',')).join(';'),
      ].join('#'),
    [highlightRoutePolylines, focusCoords]
  )

  if (basePoints.length === 0 && routePaths.length === 0) {
    return null
  }

  const previewLabel = title
    ? `Interaktive Karte zu „${title}“ öffnen`
    : 'Interaktive Karte öffnen'
  const modalTitle = title ? `Route: ${title}` : 'Interaktive Karte'

  const interactiveKey = `${interactivePoints.map((p) => (p.highlight ? `*${p.id}` : p.id)).join('-')}-${routesKey}-${highlightKey}`

  return (
    <>
      <MapPreviewFrame
        points={previewPoints}
        routePaths={routePaths}
        routesKey={routesKey}
        highlightPaths={highlightPaths}
        focusCoords={focusCoords}
        highlightKey={highlightKey}
        onOpenInteractive={() => setInteractiveOpen(true)}
        previewLabel={previewLabel}
        hidden={interactiveOpen}
        frameClassName={frameClassName}
      />

      <ResponsiveModal
        open={interactiveOpen}
        onOpenChange={setInteractiveOpen}
        title={modalTitle}
        customContent
        contentClassName={cn(
          // Feste Höhe nötig: Sonst kollabiert flex-1 beim Kartenbereich (Leaflet nur absolute → ~0px).
          'flex h-[min(90dvh,760px)] min-h-0 w-full max-w-none flex-col gap-3 overflow-hidden p-4 sm:w-[min(96vw,920px)] sm:p-5'
        )}
      >
        <h2 className="shrink-0 pr-8 text-base font-semibold text-brand-heading">{modalTitle}</h2>
        <p className="sr-only">
          Verschiebbare OpenStreetMap-Karte mit der Fahrstrecke sowie Markierungen für Heimatadresse,
          Campingplätze und Rastplätze entlang aufgeklappter Streckenabschnitte.
        </p>
        {interactiveOpen ? (
          <div
            data-vaul-no-drag=""
            className="map-embed relative min-h-0 flex-1 overflow-hidden rounded-lg border border-subtle bg-muted"
          >
            <UrlaubLeafletMap
              key={`dialog-${interactiveKey}`}
              mapKey={`dialog-${interactiveKey}`}
              points={interactivePoints}
              routePaths={routePaths}
              highlightPaths={highlightPaths}
              interactive
              className="absolute inset-0 z-0"
            />
          </div>
        ) : null}
      </ResponsiveModal>
    </>
  )
}
