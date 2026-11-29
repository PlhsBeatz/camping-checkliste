'use client'

import { useCallback, useSyncExternalStore } from 'react'

/** Reagiert auf eine CSS-Media-Query (SSR/erster Render: false). */
export function useMediaQuery(query: string): boolean {
  const subscribe = useCallback(
    (onChange: () => void) => {
      const mql = window.matchMedia(query)
      mql.addEventListener('change', onChange)
      return () => mql.removeEventListener('change', onChange)
    },
    [query]
  )
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(query).matches,
    () => false
  )
}

/** Tailwind `lg` (≥ 1024 px) – ab hier zeigt die App die feste Seitenleiste. */
export function useIsLgUp(): boolean {
  return useMediaQuery('(min-width: 1024px)')
}
