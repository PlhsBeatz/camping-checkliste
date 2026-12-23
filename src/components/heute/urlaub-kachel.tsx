'use client'

import { useState } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import { parseISO } from 'date-fns'
import { useTranslations } from 'next-intl'
import { CalendarDays, MapPin, Plus, Route } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { AttentionVacationTile } from '@/lib/attention-feed'
import { vacationTileCoverSrc } from '@/lib/campingplatz-photo-url'
import { formatDateRange } from '@/lib/i18n/format'
import { cn } from '@/lib/utils'
import { HEUTE_KACHEL, HEUTE_KACHEL_FOTO, HEUTE_KACHEL_INHALT, HEUTE_KACHEL_TITELLINK } from './heute-skeleton'

/** Große Zahl mit Einheit; für Screenreader als ganzer Satz */
function Countdown({ tile }: { tile: AttentionVacationTile }) {
  const t = useTranslations('heute.countdown')
  const tc = useTranslations('common')
  const tage = tile.countdownDays ?? 0
  if (!tile.countdownKind) return null
  const satz = {
    today: t('ariaToday'),
    last_day: t('ariaLastDay'),
    remaining: t('ariaRemaining', { count: tage }),
    until_start: t('ariaUntilStart', { count: tage }),
  }[tile.countdownKind]
  return (
    <p className="shrink-0 text-right font-semibold text-accent-orange">
      <span className="sr-only">{satz}</span>
      <span aria-hidden>
        {tile.countdownKind === 'today' ? (
          <span className="text-xl font-bold">{t('today')}</span>
        ) : tile.countdownKind === 'last_day' ? (
          <span className="text-sm">
            {t('lastDayTop')} {t('lastDayBottom')}
          </span>
        ) : (
          <>
            {tile.countdownKind === 'remaining' ? <span className="block text-xs">{t('noch')}</span> : null}
            <span className="block text-3xl font-bold leading-none md:text-4xl xl:text-[2.75rem]">{tage}</span>
            <span className="text-[13px]">{tc('dayWord', { count: tage })}</span>
          </>
        )}
      </span>
    </p>
  )
}

/** Laufender bzw. nächster Urlaub; die ganze Kachel öffnet den Reiseplan. */
export function UrlaubKachel({ tile }: { tile: AttentionVacationTile | null }) {
  const t = useTranslations('heute')
  /** Lädt das Foto nicht, lieber ohne Bild als mit leerer Fläche */
  const [defektesCover, setDefektesCover] = useState<string | null>(null)
  const coverUrl = vacationTileCoverSrc(tile, 800)

  if (!tile) {
    return (
      <section aria-label={t('urlaub')} className={HEUTE_KACHEL}>
        <div className={HEUTE_KACHEL_INHALT}>
          <div className="space-y-1">
            <p className="text-[13px] text-muted-foreground">{t('urlaub')}</p>
            <h2 className="text-xl font-bold leading-tight text-brand-heading xl:text-2xl">{t('keinUrlaub')}</h2>
          </div>
          <p className="text-sm text-muted-foreground">{t('keinUrlaubText')}</p>
          <div className="mt-auto">
            <Button asChild className="max-md:h-11 max-md:w-full">
              <Link href="/urlaube" prefetch={false}>
                <Plus className="mr-2 h-4 w-4" aria-hidden />
                {t('createUrlaub')}
              </Link>
            </Button>
          </div>
        </div>
      </section>
    )
  }

  return (
    <section aria-label={t('urlaub')} className={cn(HEUTE_KACHEL, 'max-md:flex-row')}>
      {coverUrl && coverUrl !== defektesCover ? (
        <div className={cn('relative shrink-0 bg-muted', HEUTE_KACHEL_FOTO)}>
          <Image
            src={coverUrl}
            alt=""
            width={800}
            height={480}
            unoptimized
            onError={() => setDefektesCover(coverUrl)}
            className="absolute inset-0 h-full w-full object-cover"
          />
        </div>
      ) : null}
      <div className={HEUTE_KACHEL_INHALT}>
        <div className="flex items-start justify-between gap-3 md:gap-4">
          <div className="min-w-0 md:space-y-1">
            <p className="text-[13px] text-muted-foreground">
              {!tile.countdownKind || tile.countdownKind === 'until_start' ? t('naechsterUrlaub') : t('aktuellerUrlaub')}
            </p>
            <h2 className="text-balance break-words text-lg font-bold leading-tight text-brand-heading md:text-xl xl:text-2xl">
              <Link href={tile.href} prefetch={false} data-kartenlink className={HEUTE_KACHEL_TITELLINK}>
                {tile.titel}
              </Link>
            </h2>
          </div>
          <Countdown tile={tile} />
        </div>
        <div className="space-y-1 text-sm md:space-y-1.5">
          <p className="flex items-center gap-2">
            <CalendarDays className="h-4 w-4 shrink-0 text-brand-heading" aria-hidden />
            {formatDateRange(parseISO(tile.startdatum.slice(0, 10)), parseISO(tile.enddatum.slice(0, 10)), {
              day: 'numeric',
              month: 'long',
              year: 'numeric',
            })}
          </p>
          {tile.campingplatzName ? (
            <p className="flex items-center gap-2">
              <MapPin className="h-4 w-4 shrink-0 text-brand-heading" aria-hidden />
              <span className="min-w-0 truncate">
                {tile.campingplatzName}
                {tile.extraCampingCount > 0 ? ` +${tile.extraCampingCount}` : ''}
              </span>
            </p>
          ) : null}
        </div>
        {/* Am Smartphone öffnet die ganze Kachel den Reiseplan, der Button würde nur Höhe kosten */}
        <div className="relative z-[2] mt-auto max-md:hidden">
          <Button asChild>
            <Link href={tile.href} prefetch={false}>
              <Route className="mr-2 h-4 w-4" aria-hidden />
              {t('openReiseplan')}
            </Link>
          </Button>
        </div>
      </div>
    </section>
  )
}
