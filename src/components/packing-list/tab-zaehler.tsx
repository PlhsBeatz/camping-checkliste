'use client'

import { useState, type CSSProperties } from 'react'
import { useTranslations } from 'next-intl'
import { Haken } from '@/components/haken'
import { cn } from '@/lib/utils'

/**
 * Offene Einträge am Tab. Beim Abhaken rollt die Zahl weiter, bei null wird sie zum Haken.
 * Wechseln Profil oder Filter (`kontext`), springt sie ohne Bewegung um.
 */
export function TabZaehler({ offen, kontext }: { offen: number; kontext: string }) {
  const t = useTranslations('packliste.list')
  const [stand, setStand] = useState<{ offen: number; kontext: string; vorher: number | null }>({
    offen,
    kontext,
    vorher: null,
  })
  if (stand.offen !== offen || stand.kontext !== kontext) {
    setStand({ offen, kontext, vorher: stand.kontext === kontext ? stand.offen : null })
  }
  const { vorher } = stand

  if (offen === 0) {
    return (
      <span className={cn('ml-1.5 inline-flex', vorher !== null && 'motion-safe:animate-fertig')}>
        <Haken className="h-3.5 w-3.5" strokeWidth={3} />
        <span className="sr-only normal-case">{t('allPacked')}</span>
      </span>
    )
  }
  const rollt = vorher !== null && vorher > 0
  return (
    <span className="relative ml-1.5 inline-flex h-5 min-w-5 items-center justify-center overflow-hidden rounded-full bg-muted px-1.5 text-xs font-semibold tracking-normal tabular-nums normal-case text-muted-foreground">
      <span
        aria-hidden
        className="inline-flex"
        // Weniger offen: Die Zahl rollt nach oben weiter, sonst nach unten zurück
        style={{ '--rollt': rollt && vorher < offen ? -1 : 1 } as CSSProperties}
      >
        {rollt && (
          <span
            key={`alt-${vorher}`}
            className="absolute inset-0 flex items-center justify-center opacity-0 motion-safe:animate-zahl-raus"
          >
            {vorher}
          </span>
        )}
        <span key={offen} className={cn(rollt && 'motion-safe:animate-zahl-rein')}>
          {offen}
        </span>
      </span>
      <span className="sr-only">{t('tabOpen', { count: offen })}</span>
    </span>
  )
}
