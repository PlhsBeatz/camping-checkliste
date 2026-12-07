'use client'

import dynamic from 'next/dynamic'
import { useId, useMemo } from 'react'
import { useTranslations } from 'next-intl'
import type { VerbrauchMedium, VerbrauchMessung } from '@/lib/db/verbrauch'
import { formatVerbrauch, scaleVerbrauchAnzeige } from '@/lib/verbrauch-format'
import {
  computeAlleVerbrauchUebersichten,
  VERBRAUCH_UEBERSICHT_JAHRE,
  type VerbrauchUebersichtStats,
} from '@/lib/verbrauch-uebersicht'
import { cn } from '@/lib/utils'

/** Rein dekorativ und absolut positioniert → ohne Platzhalter nachladen, kein Layout-Sprung. */
const Sparkline = dynamic(
  () => import('@/components/verbrauch/verbrauch-sparkline.impl').then((m) => m.Sparkline),
  { ssr: false, loading: () => null }
)

function UebersichtKarte({
  stats,
  selected,
  onSelect,
}: {
  stats: VerbrauchUebersichtStats
  selected: boolean
  onSelect: () => void
}) {
  const t = useTranslations('verbrauch.uebersicht')
  const uid = useId().replace(/:/g, '')
  const { medium, durchschnittProTag, punkte, tripCount } = stats
  const hasSpark = punkte.length >= 2
  const avgAnzeige =
    durchschnittProTag != null
      ? scaleVerbrauchAnzeige(durchschnittProTag, medium.einheit)
      : null

  return (
    <button
      type="button"
      onClick={onSelect}
      className={cn(
        'relative overflow-hidden rounded-lg border bg-card text-left shadow-sm transition-colors',
        'hover:border-primary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40',
        selected && 'border-primary ring-1 ring-primary/30'
      )}
    >
      {hasSpark && (
        <div
          className="pointer-events-none absolute inset-x-0 bottom-0 top-8 opacity-90"
          aria-hidden
        >
          <Sparkline punkte={punkte} gradientId={`verbr-grad-${uid}`} />
        </div>
      )}

      <div className="relative z-10 flex flex-col gap-1 px-3 py-3 sm:px-4 sm:py-3.5 min-h-[6.5rem] sm:min-h-[7.5rem]">
        <p className="text-[0.65rem] sm:text-xs font-semibold uppercase tracking-wide text-muted-foreground truncate">
          {medium.name}
        </p>
        <div className="mt-auto">
          {avgAnzeige != null ? (
            <>
              <p className="text-xl sm:text-3xl font-bold tracking-tight tabular-nums text-brand-heading leading-none">
                {formatVerbrauch(
                  avgAnzeige.value,
                  avgAnzeige.einheit === 'g' || avgAnzeige.einheit === 'ml'
                    ? avgAnzeige.decimals
                    : 2
                )}
                <span className="ml-1 text-sm sm:text-base font-semibold text-muted-foreground">
                  {t('proTag', { einheit: avgAnzeige.einheit })}
                </span>
              </p>
              <p className="mt-1 text-xs sm:text-sm text-muted-foreground">
                {t('reisen', { count: tripCount })}
                {punkte.length > 0 ? (
                  <span className="text-muted-foreground/70">
                    {t('jahre', { count: VERBRAUCH_UEBERSICHT_JAHRE })}
                  </span>
                ) : null}
              </p>
            </>
          ) : (
            <>
              <p className="text-xl sm:text-3xl font-bold tracking-tight text-muted-foreground/40 leading-none">
                —
              </p>
              <p className="mt-1 text-xs sm:text-sm text-muted-foreground">
                {t('keineMessungen')}
              </p>
            </>
          )}
        </div>
      </div>
    </button>
  )
}

export function VerbrauchUebersichtKarten({
  medien,
  messungen,
  activeSchluessel,
  onSelect,
}: {
  medien: VerbrauchMedium[]
  messungen: VerbrauchMessung[]
  activeSchluessel: string
  onSelect: (schluessel: string) => void
}) {
  const stats = useMemo(
    () => computeAlleVerbrauchUebersichten(medien, messungen),
    [medien, messungen]
  )

  if (medien.length === 0) return null

  return (
    <div className="grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-3">
      {stats.map((s) => (
        <UebersichtKarte
          key={s.medium.id}
          stats={s}
          selected={activeSchluessel === s.medium.schluessel}
          onSelect={() => onSelect(s.medium.schluessel)}
        />
      ))}
    </div>
  )
}
