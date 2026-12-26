'use client'

import { useTranslations } from 'next-intl'
import { differenceCalendarDays, normalizeCalendarDate, todayInAppTimezone } from '@/lib/app-timezone'
import { formatBookingMoney } from '@/lib/booking-format'
import { formatCalendarDateDe } from '@/lib/booking-stay-dates'
import { faelligkeitText, RESTZAHLUNG_BALD_TAGE } from '@/lib/restzahlung'
import { cn } from '@/lib/utils'

/** Offene Restzahlung in den Buchungsdetails (#536): Betrag groß, Fälligkeit darunter, Dringendes auch als Text */
export function RestzahlungHinweis({
  betrag,
  waehrung,
  faelligAm,
}: {
  /** `null`: kein Gesamtpreis erfasst – dann steht nur das Datum da */
  betrag: number | null
  waehrung: string
  faelligAm: string | null
}) {
  const t = useTranslations('buchung.details')
  const tf = useTranslations('heute.feed')
  const tage = faelligAm ? differenceCalendarDays(normalizeCalendarDate(faelligAm), todayInAppTimezone()) : null
  const ueberfaellig = tage !== null && tage < 0
  const bald = tage !== null && tage >= 0 && tage <= RESTZAHLUNG_BALD_TAGE

  return (
    <div
      role="group"
      aria-label={t('restzahlung')}
      className={cn(
        'rounded-xl border px-4 py-3 shadow-sm',
        ueberfaellig
          ? 'border-destructive/40 bg-destructive/10'
          : bald
            ? 'border-brand-orange/40 bg-brand-orange/15'
            : 'border-subtle bg-card'
      )}
    >
      <p className="flex flex-wrap items-baseline gap-x-2 text-brand-heading">
        <span className="text-sm font-medium">{t('restzahlung')}</span>
        {betrag !== null && (
          <span className="text-lg font-semibold tabular-nums">{formatBookingMoney(betrag, waehrung)}</span>
        )}
      </p>
      {faelligAm && tage !== null && (
        <p className="text-sm">
          {t('faelligAm', { datum: formatCalendarDateDe(faelligAm) })}
          {(ueberfaellig || bald) && (
            <span className={cn('font-medium', ueberfaellig ? 'text-destructive' : 'text-accent-orange')}>
              {` · ${faelligkeitText(tf, tage)}`}
            </span>
          )}
        </p>
      )}
    </div>
  )
}
