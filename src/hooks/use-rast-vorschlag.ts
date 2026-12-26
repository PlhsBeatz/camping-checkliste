'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ApiResponse } from '@/lib/api-types'
import type { NearbyPlaceResult } from '@/app/api/places/nearby/route'
import { abstandM, type Punkt } from '@/lib/halt-erkennung'
import {
  grundGegenSuche,
  grundNachSuche,
  leseErledigte,
  merkeErledigt,
  RAST_SUCHE_WARTEZEIT_MS,
  type RastGrund,
  type RastLage,
  type RastSuche,
} from '@/lib/rast-vorschlag'
import { RASTPLATZ_NEARBY_RADIUS_M } from '@/lib/rastplatz-place-types'
import { getCachedRastplaetze } from '@/lib/offline-sync'
import { sucheEreignis } from '@/lib/reise-protokoll'
import { protokolliere } from '@/lib/reise-protokoll-speicher'

/** Ergebnis wiederverwenden, solange der neue Halt praktisch derselbe Ort ist (Google-Kontingent) */
const GLEICHER_ORT_M = 150
const ERGEBNIS_GILT_MS = 10 * 60_000
const MAX_VERSUCHE = 10

export type ManuelleRast = {
  status: 'ortung' | 'sucht' | 'fertig' | 'ortungFehler' | 'suchFehler' | 'warten'
  ort: Punkt | null
  orte: NearbyPlaceResult[]
}

type Vorschlag = { ort: Punkt; orte: NearbyPlaceResult[]; schluessel: string }

class WartenFehler extends Error {}

async function sucheOrte(ort: Punkt): Promise<NearbyPlaceResult[]> {
  const res = await fetch('/api/places/nearby', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ lat: ort.lat, lng: ort.lng, radius: RASTPLATZ_NEARBY_RADIUS_M }),
  })
  if (res.status === 429) throw new WartenFehler()
  const json = (await res.json()) as ApiResponse<NearbyPlaceResult[]>
  if (!json.success) throw new Error('Ortssuche fehlgeschlagen')
  return json.data ?? []
}

function aktuellerStandort(): Promise<Punkt> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error('kein GPS'))
      return
    }
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude }),
      reject,
      { enableHighAccuracy: true, maximumAge: 20_000, timeout: 20_000 }
    )
  })
}

/**
 * Aus einem erkannten Halt wird höchstens ein Vorschlag (#215): erst Ort suchen, dann zeigen –
 * so bleibt der Hinweis im Stau aus und nennt nie den vorherigen Rastplatz.
 */
export function useRastVorschlag(lage: Omit<RastLage, 'gespeicherte' | 'erledigte'>) {
  const { halt, position } = lage
  const haltSeit = halt?.seit ?? null
  const [erledigte, setErledigte] = useState<Punkt[]>([])
  const [gespeicherte, setGespeicherte] = useState<{ haltSeit: number; orte: Punkt[] } | null>(null)
  const [suche, setSuche] = useState<{ haltSeit: number; ergebnis: RastSuche } | null>(null)
  const [manuell, setManuell] = useState<ManuelleRast | null>(null)
  const letzteSuche = useRef<{ ort: Punkt; t: number; orte: NearbyPlaceResult[] } | null>(null)
  const manuellLauf = useRef(0)

  useEffect(() => setErledigte(leseErledigte()), [])

  // Schon gespeicherte Rastplätze am Halt: aus der Offline-Kopie, ohne weitere Anfrage
  useEffect(() => {
    if (haltSeit == null) return
    let abgebrochen = false
    void getCachedRastplaetze()
      .catch(() => [])
      .then((orte) => {
        if (!abgebrochen) setGespeicherte({ haltSeit, orte: orte.filter((r) => !r.is_archived) })
      })
    return () => {
      abgebrochen = true
    }
  }, [haltSeit])

  const gespeicherteBereit = gespeicherte?.haltSeit === haltSeit
  const vorabGrund = grundGegenSuche({
    ...lage,
    erledigte,
    gespeicherte: gespeicherteBereit ? (gespeicherte?.orte ?? []) : [],
  })
  const suchen = halt != null && vorabGrund == null && gespeicherteBereit
  const suchLat = halt?.lat ?? null
  const suchLng = halt?.lng ?? null

  const sucheMitMerken = useCallback(async (ort: Punkt) => {
    const letzte = letzteSuche.current
    if (letzte && Date.now() - letzte.t < ERGEBNIS_GILT_MS && abstandM(letzte.ort, ort) < GLEICHER_ORT_M) {
      return letzte.orte
    }
    try {
      const orte = await sucheOrte(ort)
      letzteSuche.current = { ort, t: Date.now(), orte }
      protokolliere(sucheEreignis(ort, orte))
      return orte
    } catch (e) {
      const ergebnis = e instanceof WartenFehler ? 'warten' : 'fehler'
      protokolliere({ typ: 'suche', ergebnis, anzahl: 0, naechsterM: null })
      throw e
    }
  }, [])

  useEffect(() => {
    if (!suchen || haltSeit == null || suchLat == null || suchLng == null) return
    let abgebrochen = false
    let timer: number | undefined
    let versuch = 0
    const lauf = async () => {
      versuch += 1
      try {
        const orte = await sucheMitMerken({ lat: suchLat, lng: suchLng })
        if (!abgebrochen) setSuche({ haltSeit, ergebnis: { status: 'fertig', orte } })
      } catch (e) {
        if (abgebrochen) return
        // Funkloch oder Suchabstand: am selben Halt später noch einmal
        setSuche({ haltSeit, ergebnis: { status: e instanceof WartenFehler ? 'sucht' : 'fehler' } })
        if (versuch < MAX_VERSUCHE) timer = window.setTimeout(() => void lauf(), RAST_SUCHE_WARTEZEIT_MS)
      }
    }
    void lauf()
    return () => {
      abgebrochen = true
      window.clearTimeout(timer)
    }
  }, [suchen, haltSeit, suchLat, suchLng, sucheMitMerken])

  const ergebnis = suche && suche.haltSeit === haltSeit ? suche.ergebnis : null
  const grund: RastGrund = vorabGrund ?? (halt ? grundNachSuche(halt, ergebnis) : 'inBewegung')
  const vorschlag = useMemo<Vorschlag | null>(
    () =>
      grund === 'vorschlag' && suchLat != null && suchLng != null && ergebnis?.status === 'fertig'
        ? { ort: { lat: suchLat, lng: suchLng }, orte: ergebnis.orte, schluessel: String(haltSeit) }
        : null,
    [grund, suchLat, suchLng, ergebnis, haltSeit]
  )

  const erledigt = useCallback((ort: Punkt | null) => {
    manuellLauf.current += 1
    setManuell(null)
    if (ort) setErledigte(merkeErledigt(ort))
  }, [])

  /** „Ich mache gerade Rast“: sucht am aktuellen Ort, unabhängig von Strecke und Halt-Erkennung */
  const bekannterOrt = halt?.bestaetigt ? halt : position
  const manuellStarten = async () => {
    const lauf = ++manuellLauf.current
    protokolliere({ typ: 'rastKnopf' })
    const setze = (m: ManuelleRast) => {
      if (manuellLauf.current === lauf) setManuell(m)
    }
    let ort: Punkt | null = bekannterOrt ? { lat: bekannterOrt.lat, lng: bekannterOrt.lng } : null
    if (!ort) {
      setze({ status: 'ortung', ort: null, orte: [] })
      try {
        ort = await aktuellerStandort()
      } catch {
        setze({ status: 'ortungFehler', ort: null, orte: [] })
        return
      }
    }
    setze({ status: 'sucht', ort, orte: [] })
    try {
      setze({ status: 'fertig', ort, orte: await sucheMitMerken(ort) })
    } catch (e) {
      setze({ status: e instanceof WartenFehler ? 'warten' : 'suchFehler', ort, orte: [] })
    }
  }

  return { grund, vorschlag, manuell, manuellStarten, erledigt }
}
