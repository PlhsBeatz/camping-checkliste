'use client'

import { useCallback, useRef, useState } from 'react'

/** Zoom-Zustand: Skalierung + Verschiebung (px) relativ zur Bildmitte. */
export type PinchZoomState = { scale: number; x: number; y: number }

/** Geometrie des Bildes ohne Zoom: Mittelpunkt im Viewport + Layout-Größe. */
export type PinchZoomBox = { cx: number; cy: number; w: number; h: number }

type Point = { x: number; y: number }

const ZOOM_IDENTITY: PinchZoomState = { scale: 1, x: 0, y: 0 }
export const PINCH_ZOOM_MAX = 5
/** Zielstufe für Doppeltipp / Doppelklick */
const PINCH_ZOOM_TAP = 2.5
/** Während der Geste leicht unter 1 erlaubt (federt danach zurück) */
const PINCH_ZOOM_MIN_GESTURE = 0.7

function viewport() {
  if (typeof window === 'undefined') return { w: 400, h: 800 }
  return { w: window.innerWidth, h: window.innerHeight }
}

/**
 * Verschiebung so begrenzen, dass ein vergrößertes Bild den Viewport nicht freigibt;
 * ist es in einer Achse kleiner als der Viewport, bleibt es dort an der Ausgangsposition.
 */
function clampPan(box: PinchZoomBox, s: PinchZoomState): PinchZoomState {
  const vp = viewport()
  const axis = (t: number, c: number, size: number, vpSize: number) => {
    const scaled = size * s.scale
    if (scaled <= vpSize) return 0
    const min = vpSize - c - scaled / 2
    const max = scaled / 2 - c
    return Math.min(max, Math.max(min, t))
  }
  return {
    scale: s.scale,
    x: axis(s.x, box.cx, box.w, vp.w),
    y: axis(s.y, box.cy, box.h, vp.h),
  }
}

/**
 * Neue Verschiebung, damit der Bildpunkt unter `from` (bei Zoom `base`) nach dem Zoom
 * auf `scale` unter `to` liegt.
 */
function zoomAround(
  box: PinchZoomBox,
  base: PinchZoomState,
  scale: number,
  from: Point,
  to: Point
): PinchZoomState {
  const k = scale / base.scale
  return {
    scale,
    x: to.x - box.cx - k * (from.x - box.cx - base.x),
    y: to.y - box.cy - k * (from.y - box.cy - base.y),
  }
}

const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)
const mid = (a: Point, b: Point): Point => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })

/**
 * Zoom-Logik für Vollbild-Fotos: Pinch, Verschieben, Doppeltipp und Mausrad.
 * Liefert nur Zustand + Gesten-Funktionen; die Event-Verdrahtung macht die Komponente
 * (z. B. `PhotoLightbox`), damit sie sich mit Wisch-Gesten abstimmen kann.
 */
export function usePinchZoom(getBox: () => PinchZoomBox | null) {
  const [zoom, setZoomState] = useState<PinchZoomState>(ZOOM_IDENTITY)
  /** Weiche Übergänge nur bei Doppeltipp/Zurückfedern, nicht während der Geste */
  const [animate, setAnimate] = useState(false)
  const zoomRef = useRef<PinchZoomState>(ZOOM_IDENTITY)
  const gestureRef = useRef<
    | { kind: 'pinch'; base: PinchZoomState; d0: number; m0: Point }
    | { kind: 'pan'; base: PinchZoomState; p0: Point }
    | null
  >(null)

  const setZoom = useCallback((next: PinchZoomState, withAnimation: boolean) => {
    zoomRef.current = next
    setAnimate(withAnimation)
    setZoomState(next)
  }, [])

  const isZoomed = useCallback(() => zoomRef.current.scale > 1.01, [])

  const reset = useCallback(
    (withAnimation = false) => {
      gestureRef.current = null
      setZoom(ZOOM_IDENTITY, withAnimation)
    },
    [setZoom]
  )

  /** Nach einer Geste: unter 1 zurück auf 1, sonst in die Grenzen schieben. */
  const settle = useCallback(() => {
    const box = getBox()
    const cur = zoomRef.current
    if (!box || cur.scale <= 1.01) {
      setZoom(ZOOM_IDENTITY, true)
      return
    }
    const scale = Math.min(PINCH_ZOOM_MAX, cur.scale)
    setZoom(clampPan(box, { ...cur, scale }), true)
  }, [getBox, setZoom])

  const pinchStart = useCallback((a: Point, b: Point) => {
    gestureRef.current = { kind: 'pinch', base: zoomRef.current, d0: dist(a, b), m0: mid(a, b) }
  }, [])

  const pinchMove = useCallback(
    (a: Point, b: Point) => {
      const g = gestureRef.current
      const box = getBox()
      if (!g || g.kind !== 'pinch' || !box || g.d0 < 1) return
      const scale = Math.min(
        PINCH_ZOOM_MAX * 1.15,
        Math.max(PINCH_ZOOM_MIN_GESTURE, g.base.scale * (dist(a, b) / g.d0))
      )
      setZoom(zoomAround(box, g.base, scale, g.m0, mid(a, b)), false)
    },
    [getBox, setZoom]
  )

  const panStart = useCallback((p: Point) => {
    gestureRef.current = { kind: 'pan', base: zoomRef.current, p0: p }
  }, [])

  const panMove = useCallback(
    (p: Point) => {
      const g = gestureRef.current
      const box = getBox()
      if (!g || g.kind !== 'pan' || !box) return
      setZoom(
        clampPan(box, {
          scale: g.base.scale,
          x: g.base.x + (p.x - g.p0.x),
          y: g.base.y + (p.y - g.p0.y),
        }),
        false
      )
    },
    [getBox, setZoom]
  )

  const gestureEnd = useCallback(() => {
    gestureRef.current = null
    settle()
  }, [settle])

  /** Doppeltipp/Doppelklick: hinein an der Stelle, bzw. zurück auf 1. */
  const toggleAt = useCallback(
    (p: Point) => {
      const box = getBox()
      if (!box) return
      if (isZoomed()) {
        setZoom(ZOOM_IDENTITY, true)
        return
      }
      setZoom(clampPan(box, zoomAround(box, ZOOM_IDENTITY, PINCH_ZOOM_TAP, p, p)), true)
    },
    [getBox, isZoomed, setZoom]
  )

  /** Mausrad (Desktop): stufenlos um den Cursor zoomen. */
  const wheelAt = useCallback(
    (p: Point, deltaY: number) => {
      const box = getBox()
      if (!box) return
      const cur = zoomRef.current
      const scale = Math.min(PINCH_ZOOM_MAX, Math.max(1, cur.scale * Math.exp(-deltaY * 0.0025)))
      if (scale <= 1.01) {
        setZoom(ZOOM_IDENTITY, false)
        return
      }
      setZoom(clampPan(box, zoomAround(box, cur, scale, p, p)), false)
    },
    [getBox, setZoom]
  )

  return {
    zoom,
    animate,
    isZoomed,
    reset,
    pinchStart,
    pinchMove,
    panStart,
    panMove,
    gestureEnd,
    toggleAt,
    wheelAt,
  }
}
