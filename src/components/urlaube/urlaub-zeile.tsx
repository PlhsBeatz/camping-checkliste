'use client'

import Link from 'next/link'
import { parseISO } from 'date-fns'
import { useTranslations } from 'next-intl'
import { BookingStatusBadge } from '@/components/booking-status-badge'
import { EntityThumb } from '@/components/entity-thumb'
import { firstCampingplatzCoverSrc } from '@/lib/campingplatz-photo-url'
import type { UrlaubCampingplatz, Vacation } from '@/lib/db/types'
import { formatDateRange } from '@/lib/i18n/format'
import { buchungsstatusGesamt, istLaufend, tageBisAbfahrt } from '@/lib/urlaubsliste'

/** Weiterer geplanter Urlaub als Zeile in der Karte „Danach“. */
export function UrlaubZeile({
  vacation,
  today,
  plaetze,
}: {
  vacation: Vacation
  today: string
  /** `undefined` = noch nicht geladen */
  plaetze: UrlaubCampingplatz[] | undefined
}) {
  const t = useTranslations('urlaube.liste')
  // Kein Link-Prefetch: sonst rendert der Worker beim Öffnen der Liste jede sichtbare Detailseite vor (1102)
  return (
    <li className="py-1">
      <Link
        href={`/urlaube/${vacation.id}`}
        prefetch={false}
        className="-mx-2 flex min-w-0 items-center gap-3 rounded-lg px-2 py-2 transition-colors hover:bg-muted"
      >
        <EntityThumb src={firstCampingplatzCoverSrc(plaetze, 160)} size="md" fallbackIcon="event" />
        <div className="min-w-0 flex-1 space-y-0.5">
          <p className="truncate text-[15px] font-semibold leading-5">{vacation.titel}</p>
          <p className="text-[13px] leading-[18px] text-muted-foreground">
            {formatDateRange(parseISO(vacation.startdatum), parseISO(vacation.enddatum), {
              day: 'numeric',
              month: 'long',
              year: 'numeric',
            })}
          </p>
          <div className="flex min-h-[22px] items-center justify-between gap-2 text-[13px] text-muted-foreground">
            <span>
              {istLaufend(vacation, today)
                ? t('unterwegs')
                : t('inTagen', { tage: tageBisAbfahrt(vacation, today) })}
            </span>
            {plaetze?.length ? (
              <BookingStatusBadge status={buchungsstatusGesamt(plaetze)} className="shrink-0" />
            ) : plaetze ? (
              <span className="inline-flex shrink-0 items-center rounded-full border border-dashed border-muted-foreground/50 px-2 py-px text-[11px] font-medium">
                {t('keinPlatz')}
              </span>
            ) : null}
          </div>
        </div>
      </Link>
    </li>
  )
}
