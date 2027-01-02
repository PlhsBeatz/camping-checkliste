'use client'

import { useCallback, useEffect, useRef, useState } from 'react'

const ANZEIGE_MS = 2000

/** In die Zwischenablage kopieren; `kopiert` ist danach kurz wahr, damit der Knopf selbst es bestätigt. */
export function useKopieren(): { kopiert: boolean; kopiere: (text: string) => Promise<boolean> } {
  const [kopiert, setKopiert] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])

  const kopiere = useCallback(async (text: string) => {
    try {
      await navigator.clipboard.writeText(text)
    } catch {
      return false
    }
    setKopiert(true)
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setKopiert(false), ANZEIGE_MS)
    return true
  }, [])

  return { kopiert, kopiere }
}
