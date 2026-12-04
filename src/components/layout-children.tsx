'use client'

import type { ReactNode } from 'react'

/**
 * Reicht die Seiten-`children` des Root-Layouts unverändert durch – bewusst als eigene
 * Client-Komponente zwischen dem Wrapper-`<div>` und `{children}`.
 *
 * Hintergrund (Hydration-Fehler #418): Das direkte Kind ist Nexts `OuterLayoutRouter`, der
 * zusätzlich `app/error.tsx` referenziert. Ist dieser Chunk beim Hydrieren noch nicht geladen,
 * kommt das Kind als „lazy“ aus dem RSC-Payload und die Hydration pausiert. Wird der Chunk genau
 * in diesem Moment fertig, setzt React die Arbeit per Replay fort – bei einem Host-Element wie
 * `<div>` versucht es dabei, den DOM-Knoten ein zweites Mal zu übernehmen, obwohl der
 * Hydration-Cursor schon in dessen Kinder gerückt ist → #418, die ganze Seite wird neu gerendert.
 * Pausiert stattdessen eine Funktionskomponente, ist das Replay unkritisch.
 */
export function LayoutChildren({ children }: { children: ReactNode }) {
  return <>{children}</>
}
