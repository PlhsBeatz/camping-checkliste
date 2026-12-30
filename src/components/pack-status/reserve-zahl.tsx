'use client'

import { useState, type CSSProperties } from 'react'
import { cn, formatWeight } from '@/lib/utils'

/**
 * Reserve eines Transportmittels. Ändert sie sich, rollt die Zahl wie am Tab der Packliste weiter;
 * kam die Änderung von einem anderen Gerät (`fremd`), leuchtet dazu die Karte grün auf.
 * Beim Laden steht die Zahl ohne Bewegung da. Das umgebende Element braucht `relative`.
 */
export function ReserveZahl({ kg, fremd, className }: { kg: number; fremd: boolean; className?: string }) {
  const text = formatWeight(kg, 0)
  const [stand, setStand] = useState<{ kg: number; text: string; vorher: string | null; steigt: boolean; fremd: number }>(
    { kg, text, vorher: null, steigt: false, fremd: 0 }
  )
  // Nur sichtbare Änderungen: Unter einem Kilogramm bleibt die Anzeige gleich
  if (stand.text !== text) {
    setStand({ kg, text, vorher: stand.text, steigt: kg > stand.kg, fremd: fremd ? stand.fremd + 1 : 0 })
  }
  const { vorher } = stand

  return (
    <>
      {stand.fremd > 0 && (
        <span
          key={stand.fremd}
          aria-hidden
          data-fremd-geaendert
          className="pointer-events-none absolute inset-0 rounded-xl animate-pack-item-update"
        />
      )}
      <p
        className={cn('relative overflow-hidden text-xl font-bold leading-tight tabular-nums', className)}
        style={{ '--rollt': stand.steigt ? 1 : -1 } as CSSProperties}
      >
        {vorher !== null && (
          <span
            key={`alt-${vorher}`}
            aria-hidden
            className="absolute inset-0 whitespace-nowrap opacity-0 motion-safe:animate-zahl-raus"
          >
            {vorher}
          </span>
        )}
        <span key={text} className={cn('inline-block', vorher !== null && 'motion-safe:animate-zahl-rein')}>
          {text}
        </span>
      </p>
    </>
  )
}
