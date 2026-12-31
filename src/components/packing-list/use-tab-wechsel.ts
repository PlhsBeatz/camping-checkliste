import { useCallback, useLayoutEffect, useRef, useState, type AnimationEvent, type CSSProperties } from 'react'

interface TabWechsel {
  von: string
  nach: string
  /** 1 = der neue Tab liegt rechts, -1 = links */
  richtung: 1 | -1
  scrollVorher: number
}

/**
 * Blättern zwischen den Hauptkategorien: Alte und neue Liste gleiten nebeneinander weiter.
 * Die alte Liste bleibt dafür bis zum Ende der Bewegung stehen – ohne Überblenden, das wirkte wie Flackern (#569).
 */
export function useTabWechsel(aktiv: string, scrollBereich: HTMLElement | null) {
  const [wechsel, setWechsel] = useState<TabWechsel | null>(null)
  const alteListeRef = useRef<HTMLDivElement | null>(null)
  // Springt der Tab zwischendurch ohne Bewegung um (Profil, Filter), gilt der Wechsel nicht mehr
  const laufend = wechsel?.nach === aktiv ? wechsel : null

  const starteWechsel = useCallback(
    (von: string, nach: string, richtung: 1 | -1) => {
      if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
      setWechsel({ von, nach, richtung, scrollVorher: scrollBereich?.scrollTop ?? 0 })
    },
    [scrollBereich]
  )

  // Ist die neue Liste kürzer, rückt der Scrollstand nach – die alte bleibt trotzdem auf ihrer Höhe
  useLayoutEffect(() => {
    const alteListe = alteListeRef.current
    if (!laufend || !alteListe || !scrollBereich) return
    alteListe.style.top = `${scrollBereich.scrollTop - laufend.scrollVorher}px`
    return () => {
      alteListe.style.top = ''
    }
  }, [laufend, scrollBereich])

  /** Zusätzliche Props für den `TabsContent` einer Hauptkategorie */
  const listenProps = (tab: string) => {
    if (!laufend || (tab !== laufend.von && tab !== laufend.nach)) return null
    const style = { '--tab-richtung': laufend.richtung } as CSSProperties
    if (tab === laufend.von) {
      return {
        ref: alteListeRef,
        forceMount: true as const,
        inert: true,
        'aria-hidden': true,
        style,
        className: 'pointer-events-none absolute inset-x-0 top-0 [overflow-anchor:none] animate-tab-raus',
      }
    }
    return {
      style,
      className: 'animate-tab-rein',
      onAnimationEnd: (e: AnimationEvent<HTMLDivElement>) => {
        // Animationen der Zeilen steigen bis hierher auf
        if (e.target === e.currentTarget) setWechsel(null)
      },
    }
  }

  return { wechselLaeuft: laufend !== null, starteWechsel, listenProps }
}
