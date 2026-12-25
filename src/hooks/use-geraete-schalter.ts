'use client'

import { useCallback, useSyncExternalStore } from 'react'
import {
  beobachteGeraeteSchalter,
  leseGeraeteSchalter,
  schreibeGeraeteSchalter,
  type GeraeteSchalter,
} from '@/lib/geraete-schalter'

/** Gerätebezogene Ein/Aus-Einstellung. Standard: an, auf dem Server immer `true`. */
export function useGeraeteSchalter(name: GeraeteSchalter): [boolean, (an: boolean) => void] {
  const an = useSyncExternalStore(beobachteGeraeteSchalter, () => leseGeraeteSchalter(name), () => true)
  const setzen = useCallback((next: boolean) => schreibeGeraeteSchalter(name, next), [name])
  return [an, setzen]
}
