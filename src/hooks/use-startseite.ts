'use client'

import { useSyncExternalStore } from 'react'
import { beobachteGeraeteSchalter } from '@/lib/geraete-schalter'
import { leseStartseite, schreibeStartseite, type Startseite } from '@/lib/startseite'

/** Startseite dieses Geräts (#525). Auf dem Server immer „heute“. */
export function useStartseite(): [Startseite, (startseite: Startseite) => void] {
  const startseite = useSyncExternalStore(beobachteGeraeteSchalter, leseStartseite, () => 'heute' as const)
  return [startseite, schreibeStartseite]
}
