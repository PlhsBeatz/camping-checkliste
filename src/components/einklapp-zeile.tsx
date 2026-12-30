import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

/** Erst ist der Haken zu sehen (150 ms), dann klappt die Zeile zusammen (250 ms). */
export const ZEILE_ZU_MS = 400
export const ZEILE_AUF_MS = 250

export type ZeilenBewegung = 'zu' | 'auf' | null

/** Listenzeile, die beim Verschwinden zusammenklappt, damit die folgenden weich nachrücken. */
export function EinklappZeile({ bewegung, children }: { bewegung: ZeilenBewegung; children: ReactNode }) {
  return (
    <div
      data-bewegung={bewegung ?? undefined}
      className={cn(
        'grid grid-cols-1',
        bewegung === 'zu' && 'pointer-events-none motion-safe:animate-zeile-zu',
        bewegung === 'auf' && 'motion-safe:animate-zeile-auf'
      )}
    >
      <div className={cn('min-w-0', bewegung && 'min-h-0 overflow-hidden')}>{children}</div>
    </div>
  )
}
