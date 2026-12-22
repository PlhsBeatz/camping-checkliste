'use client'

import Link from 'next/link'
import { parseISO } from 'date-fns'
import { useTranslations } from 'next-intl'
import { BookingStatusBadge } from '@/components/booking-status-badge'
import { EntityThumb } from '@/components/entity-thumb'
import { ListTile } from '@/components/list-tile'
import { firstCampingplatzCoverSrc } from '@/lib/campingplatz-photo-url'
import type { UrlaubCampingplatz, Vacation } from '@/lib/db/types'
import { formatDateRange } from '@/lib/i18n/format'
import { buchungsstatusGesamt, istLaufend, tageBisAbfahrt } from '@/lib/urlaubsliste'

/** Weiterer geplanter Urlaub in der Urlaubsliste („Danach“). */
export function UrlaubTile({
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
    <ListTile asChild className="flex min-w-0 items-center gap-3 px-3 transition-colors hover:bg-muted">
      <Link href={`/urlaube/${vacation.id}`} prefetch={false}>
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
    </ListTile>
  )
}
