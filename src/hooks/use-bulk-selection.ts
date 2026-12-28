'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'

export interface BulkSelection {
  active: boolean
  ids: ReadonlySet<string>
  /** Auswahl beginnen, optional gleich mit einem Eintrag */
  start: (id?: string) => void
  toggle: (id: string) => void
  /** Mehrere auf einmal (ganze Kategorie, alle angezeigten) */
  setMany: (ids: string[], selected: boolean) => void
  stop: () => void
}

/**
 * Mehrfachauswahl nach dem Vorbild der Packliste: Wird der letzte Eintrag abgewählt oder Escape gedrückt,
 * endet die Auswahl. Escape in einem offenen Dialog oder Menü schließt nur dieses.
 */
export function useBulkSelection(): BulkSelection {
  const [active, setActive] = useState(false)
  const [ids, setIds] = useState<ReadonlySet<string>>(() => new Set())

  const start = useCallback((id?: string) => {
    setActive(true)
    setIds(new Set(id ? [id] : []))
  }, [])

  const stop = useCallback(() => {
    setActive(false)
    setIds(new Set())
  }, [])

  const setMany = useCallback(
    (betroffen: string[], selected: boolean) => {
      const next = new Set(ids)
      for (const id of betroffen) {
        if (selected) next.add(id)
        else next.delete(id)
      }
      setIds(next)
      if (next.size === 0) setActive(false)
    },
    [ids]
  )

  const toggle = useCallback((id: string) => setMany([id], !ids.has(id)), [ids, setMany])

  useEffect(() => {
    if (!active) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented) stop()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [active, stop])

  return useMemo(() => ({ active, ids, start, toggle, setMany, stop }), [active, ids, start, toggle, setMany, stop])
}
