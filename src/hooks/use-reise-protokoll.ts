'use client'

import { useCallback, useEffect, useRef } from 'react'
import type { Punkt } from '@/lib/halt-erkennung'
import type { ProtokollLage } from '@/lib/reise-protokoll'
import {
  protokolliere,
  raeumeProtokollAuf,
  schreibePuffer,
  steuereProtokoll,
} from '@/lib/reise-protokoll-speicher'

/**
 * Reiseprotokoll steuern (#215): zeichnet nur an Reisetagen auf und hält jede Änderung der Lage fest.
 * Liefert `markieren` für „Hier fehlte ein Vorschlag“ – das geht auch, wenn kein Reisetag erkannt wurde.
 */
export function useReiseProtokoll(
  userId: string | null,
  lage: ProtokollLage,
  position: Punkt | null,
  heimat: Punkt | null
) {
  const laeuft = userId != null && lage.reisetag
  const aktuell = useRef({ lage, position })
  aktuell.current = { lage, position }

  useEffect(() => {
    if (userId) void raeumeProtokollAuf().catch(() => {})
  }, [userId])

  useEffect(() => {
    steuereProtokoll({ laeuft, heimat })
    return () => steuereProtokoll({ laeuft: false, heimat: null })
  }, [laeuft, heimat])

  useEffect(() => {
    if (!laeuft) return
    protokolliere({ typ: 'start' })
    const beiSichtbarkeit = () => {
      const sichtbar = document.visibilityState === 'visible'
      protokolliere({ typ: sichtbar ? 'sichtbar' : 'verborgen' })
      // Im Hintergrund kann das System die App jederzeit beenden
      if (!sichtbar) void schreibePuffer()
    }
    document.addEventListener('visibilitychange', beiSichtbarkeit)
    return () => {
      document.removeEventListener('visibilitychange', beiSichtbarkeit)
      void schreibePuffer()
    }
  }, [laeuft])

  const stand = JSON.stringify(lage)
  useEffect(() => {
    if (laeuft) protokolliere({ typ: 'lage', lage: aktuell.current.lage })
  }, [laeuft, stand])

  return useCallback(async () => {
    const { lage: l, position: p } = aktuell.current
    protokolliere({ typ: 'markierung', lage: l, ...(p ? { lat: p.lat, lng: p.lng } : {}) }, true)
    await schreibePuffer()
  }, [])
}
