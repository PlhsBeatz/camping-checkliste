'use client'

import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { ListChecks, Scale } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { AttentionPackingCard } from '@/lib/attention-feed'
import { cn } from '@/lib/utils'
import { HEUTE_KACHEL, HEUTE_KACHEL_TITELLINK, HEUTE_PACK_INHALT, HEUTE_PACK_RING } from './heute-skeleton'

const RADIUS = 51
const UMFANG = 2 * Math.PI * RADIUS

/** Heller Kreis; beim Mouseover in Kartenfarbe, sonst ginge er im Hover-Hintergrund der Kachel unter */
function Ringspur() {
  return (
    <circle
      cx="60"
      cy="60"
      r={RADIUS}
      className="stroke-muted transition-colors group-has-[[data-kartenlink]:hover]/kachel:stroke-card"
    />
  )
}

/** Platzhalter, solange nichts auf der Packliste steht */
function LeererRing() {
  return (
    <div className={cn('relative shrink-0', HEUTE_PACK_RING)} aria-hidden>
      <svg viewBox="0 0 120 120" className="h-full w-full" fill="none" strokeWidth={13}>
        <Ringspur />
      </svg>
      <span className="absolute inset-0 flex items-center justify-center text-muted-foreground">
        <ListChecks className="h-7 w-7 md:h-9 md:w-9 xl:h-12 xl:w-12" strokeWidth={1.5} />
      </span>
    </div>
  )
}

function Fortschrittsring({ prozent }: { prozent: number }) {
  const t = useTranslations('heute')
  const wert = Math.min(100, Math.max(0, prozent))
  return (
    <div
      role="progressbar"
      aria-label={t('packProgress')}
      aria-valuenow={wert}
      aria-valuemin={0}
      aria-valuemax={100}
      className={cn('relative shrink-0', HEUTE_PACK_RING)}
    >
      <svg viewBox="0 0 120 120" className="h-full w-full -rotate-90" fill="none" strokeWidth={13} aria-hidden>
        <Ringspur />
        {wert > 0 ? (
          <circle
            cx="60"
            cy="60"
            r={RADIUS}
            stroke="currentColor"
            strokeLinecap="round"
            strokeDasharray={`${(wert / 100) * UMFANG} ${UMFANG}`}
            className="text-brand-heading"
          />
        ) : null}
      </svg>
      <span className="absolute inset-0 flex flex-col items-center justify-center" aria-hidden>
        <span className="text-lg font-bold leading-tight text-brand-heading md:text-2xl xl:text-[2.5rem]">
          {t('percent', { percent: wert })}
        </span>
        <span className="text-[13px] text-muted-foreground max-md:hidden">{t('packedLabel')}</span>
      </span>
    </div>
  )
}

/** Packfortschritt zum laufenden bzw. nächsten Urlaub; die ganze Kachel öffnet die Packliste. */
export function PacklisteKachel({ packing }: { packing: AttentionPackingCard | null }) {
  const t = useTranslations('heute')
  const href = packing?.href ?? '/packliste'
  const hatEintraege = packing != null && packing.total > 0
  const kg = Math.round(Math.abs(packing?.weightReserveKg ?? 0))
  const ueberladen = packing?.weightTone === 'over'

  return (
    <section aria-label={t('packliste')} className={HEUTE_KACHEL}>
      <div className={HEUTE_PACK_INHALT}>
        <div className="max-md:col-start-2 max-md:self-end md:space-y-1">
          <p className="text-[13px] text-muted-foreground">{t('packliste')}</p>
          <h2 className="text-lg font-bold leading-tight text-brand-heading md:text-xl xl:text-2xl">
            <Link href={href} prefetch={false} data-kartenlink className={HEUTE_KACHEL_TITELLINK}>
              {!hatEintraege
                ? t('packlisteLeer')
                : packing.complete
                  ? t('allesGepackt')
                  : t('nochEinpacken', { count: packing.openCount })}
            </Link>
          </h2>
        </div>
        {hatEintraege ? (
          <div className="flex flex-1 items-center gap-5 max-md:contents xl:gap-9">
            <Fortschrittsring prozent={packing.percent} />
            <div className="min-w-0 space-y-1 max-md:col-start-2 md:space-y-3">
              <p className="text-sm text-muted-foreground xl:text-base">
                {t.rich('gepacktVon', {
                  gepackt: packing.packed,
                  gesamt: packing.total,
                  zahl: (chunks) => (
                    <span className="font-bold leading-none text-brand-heading md:text-3xl xl:text-[2.75rem]">
                      {chunks}
                    </span>
                  ),
                })}
              </p>
              {packing.weightTone && packing.weightReserveKg != null ? (
                <p
                  className={cn(
                    'flex items-start gap-2 text-sm font-medium',
                    ueberladen ? 'text-destructive' : 'text-accent-orange'
                  )}
                >
                  <Scale className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
                  {ueberladen ? t('weight.overText', { kg }) : t('weight.lowText', { kg })}
                </p>
              ) : null}
            </div>
          </div>
        ) : (
          <div className="flex flex-1 items-center gap-5 max-md:contents xl:gap-9">
            <LeererRing />
            <p className="min-w-0 text-sm text-muted-foreground max-md:col-start-2 xl:text-base">
              {t('packlisteLeerText')}
            </p>
          </div>
        )}
        <div className="relative z-[2] mt-auto flex flex-wrap gap-2 max-md:col-span-2 max-md:pt-2">
          <Button asChild className="max-xl:flex-1 max-xl:px-3 max-md:h-11">
            <Link href={href} prefetch={false}>
              <ListChecks className="mr-2 h-4 w-4" aria-hidden />
              {hatEintraege && !packing.complete ? t('weiterPacken') : t('openPackliste')}
            </Link>
          </Button>
          {hatEintraege ? (
            <Button asChild variant="outline" className="max-xl:flex-1 max-xl:px-3 max-md:h-11">
              <Link href={`/pack-status?vacation=${encodeURIComponent(packing.vacationId)}`} prefetch={false}>
                <Scale className="mr-2 h-4 w-4" aria-hidden />
                {t('packStatus')}
              </Link>
            </Button>
          ) : null}
        </div>
      </div>
    </section>
  )
}
