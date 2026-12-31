'use client'

import { useEffect, useState, type ReactNode } from 'react'
import { cn } from '@/lib/utils'

/** Wie `aufklappen`/`zuklappen` in `tailwind.config.ts` */
export const AUFKLAPPEN_MS = 200

/**
 * Bereich, der auf- und zuklappt statt zu springen. Der Inhalt ist nur eingehängt, solange er zu sehen ist.
 * Von Anfang an offene Bereiche stehen ohne Bewegung da. Für Radix-`Collapsible` steckt dieselbe
 * Bewegung schon in `CollapsibleContent`.
 */
export function Aufklappen({ offen, children }: { offen: boolean; children: ReactNode }) {
  const [stand, setStand] = useState<{ offen: boolean; bewegung: 'auf' | 'zu' | null }>({ offen, bewegung: null })
  if (stand.offen !== offen) setStand({ offen, bewegung: offen ? 'auf' : 'zu' })
  const { bewegung } = stand

  useEffect(() => {
    if (!bewegung) return
    const timer = setTimeout(() => setStand((s) => ({ ...s, bewegung: null })), AUFKLAPPEN_MS)
    return () => clearTimeout(timer)
  }, [bewegung])

  if (!offen && !bewegung) return null
  return (
    <div
      data-aufklappen={bewegung ?? undefined}
      className={cn(
        'grid grid-cols-1',
        bewegung === 'auf' && 'motion-safe:animate-aufklappen',
        bewegung === 'zu' && 'pointer-events-none motion-safe:animate-zuklappen motion-reduce:hidden'
      )}
    >
      {/* Nur während der Bewegung abschneiden, sonst fehlen Fokusrahmen am Rand */}
      <div className={cn('min-w-0', bewegung && 'min-h-0 overflow-hidden')}>{children}</div>
    </div>
  )
}
