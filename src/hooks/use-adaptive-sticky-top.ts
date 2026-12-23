'use client'

import { useEffect, useState } from 'react'

/**
 * `top` für eine mitlaufende (sticky) Seitenspalte ohne eigene Scrollleiste:
 * Passt die Spalte ins Fenster, bleibt sie bei `preferredTop` stehen. Ist sie höher,
 * wird `top` negativ – sie scrollt dann mit der Seite, bis ihr Ende sichtbar ist,
 * und bleibt erst dort stehen. So ist jeder Teil erreichbar, ohne geschachteltes Scrollen.
 * Scrollt nicht die Seite, sondern ein eigener Bereich, diesen als `scrollBereich` angeben.
 */
export function useAdaptiveStickyTop(
  element: HTMLElement | null,
  preferredTop: number,
  bottomGap = 16,
  scrollBereich: HTMLElement | null = null
): number {
  const [top, setTop] = useState(preferredTop)

  useEffect(() => {
    if (!element) return
    const update = () => {
      const hoehe = scrollBereich?.clientHeight ?? window.innerHeight
      const next = Math.min(preferredTop, hoehe - element.offsetHeight - bottomGap)
      setTop((prev) => (prev === next ? prev : next))
    }
    update()
    const observer = new ResizeObserver(update)
    observer.observe(element)
    if (scrollBereich) observer.observe(scrollBereich)
    window.addEventListener('resize', update)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', update)
    }
  }, [element, preferredTop, bottomGap, scrollBereich])

  return top
}
