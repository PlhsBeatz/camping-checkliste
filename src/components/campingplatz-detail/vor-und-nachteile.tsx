'use client'

import { CircleMinus, CirclePlus, type LucideIcon } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { cn } from '@/lib/utils'
import { CAMPINGPLATZ_KARTE } from './campingplatz-detail-skeleton'

function Liste({
  titel,
  punkte,
  icon: Icon,
  iconClassName,
}: {
  titel: string
  punkte: string[]
  icon: LucideIcon
  iconClassName: string
}) {
  const gefuellt = punkte.filter((p) => p.trim())
  return (
    <div className="min-w-0 space-y-2">
      <h2 className="text-base font-semibold text-brand-heading">{titel}</h2>
      {gefuellt.length === 0 ? (
        <p className="text-sm text-muted-foreground">—</p>
      ) : (
        <ul className="space-y-2 text-sm">
          {gefuellt.map((p, i) => (
            <li key={i} className="flex items-start gap-2.5">
              <Icon className={cn('h-5 w-5 shrink-0', iconClassName)} aria-hidden />
              <span className="min-w-0 break-words">{p}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

export function VorUndNachteile({ vorteile, nachteile }: { vorteile: string[]; nachteile: string[] }) {
  const t = useTranslations('campingplaetze.detail')
  return (
    <section
      aria-label={t('prosAndCons')}
      className={cn(CAMPINGPLATZ_KARTE, 'grid grid-cols-1 gap-5 p-4 md:grid-cols-2 md:p-5')}
    >
      <Liste titel={t('pros')} punkte={vorteile} icon={CirclePlus} iconClassName="text-brand-heading" />
      <Liste titel={t('cons')} punkte={nachteile} icon={CircleMinus} iconClassName="text-accent-orange" />
    </section>
  )
}
