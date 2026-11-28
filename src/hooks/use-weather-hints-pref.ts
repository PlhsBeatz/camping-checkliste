'use client'

import { useCallback, useSyncExternalStore } from 'react'

/** Gerätebezogene Einstellung wie das Theme: Packhinweise am Wetter ein/aus (#326). */
const KEY = 'campcheck.weatherPackingHints'
const EVENT = 'campcheck:weather-hints-pref'

function read(): boolean {
  try {
    return localStorage.getItem(KEY) !== '0'
  } catch {
    return true
  }
}

function subscribe(cb: () => void): () => void {
  window.addEventListener(EVENT, cb)
  window.addEventListener('storage', cb)
  return () => {
    window.removeEventListener(EVENT, cb)
    window.removeEventListener('storage', cb)
  }
}

/** Standard: an. Auf dem Server immer `true`. */
export function useWeatherHintsPref(): [boolean, (enabled: boolean) => void] {
  const enabled = useSyncExternalStore(subscribe, read, () => true)
  const set = useCallback((next: boolean) => {
    try {
      localStorage.setItem(KEY, next ? '1' : '0')
    } catch {
      // ignore
    }
    window.dispatchEvent(new Event(EVENT))
  }, [])
  return [enabled, set]
}
