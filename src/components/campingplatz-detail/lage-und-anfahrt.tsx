'use client'

import type { ReactNode } from 'react'
import Link from 'next/link'
import { CalendarDays, ChevronRight, Globe2, MapPin, Route, type LucideIcon } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { CampingplatzOverviewMap } from '@/components/campingplatz-overview-map'
import { Button } from '@/components/ui/button'
import type { Campingplatz } from '@/lib/db/types'
import { formatNumber } from '@/lib/i18n/format'
import { formatDurationMinutes } from '@/lib/stay-format'
import { cn } from '@/lib/utils'
import { CAMPINGPLATZ_KARTE, LAGE_RASTER, LANDKARTE_HOEHE } from './campingplatz-detail-skeleton'

function webseite(raw: string | null | undefined): { href: string; label: string } | null {
  const wert = raw?.trim()
  if (!wert) return null
  return {
    href: /^https?:\/\//i.test(wert) ? wert : `https://${wert}`,
    label: wert.replace(/^https?:\/\//i, '').replace(/\/$/, ''),
  }
}

function Angabe({ icon: Icon, children }: { icon: LucideIcon; children: ReactNode }) {
  return (
    <div className="flex items-start gap-3 text-sm">
      <Icon className="mt-0.5 h-4 w-4 shrink-0 text-brand-heading" aria-hidden />
      <div className="min-w-0">{children}</div>
    </div>
  )
}

/** Landkarte, Adresse und Anfahrt eines Campingplatzes (Randspalte). */
export function LageUndAnfahrt({
  campingplatz,
  route,
  onNavigation,
}: {
  campingplatz: Campingplatz
  route: { distanceKm: number; durationMinutes: number } | null
  onNavigation: () => void
}) {
  const t = useTranslations('campingplaetze.detail')
  const link = webseite(campingplatz.webseite)
  const hatKarte = campingplatz.lat != null && campingplatz.lng != null

  return (
    <section aria-label={t('location')} className={cn(CAMPINGPLATZ_KARTE, hatKarte && LAGE_RASTER)}>
      {hatKarte ? (
        <CampingplatzOverviewMap
          lat={campingplatz.lat!}
          lng={campingplatz.lng!}
          title={campingplatz.name}
          className={LANDKARTE_HOEHE}
        />
      ) : null}
      <div className="space-y-3 p-4">
        <Angabe icon={MapPin}>
          <p className="whitespace-pre-wrap break-words">{campingplatz.adresse || t('noAddress')}</p>
        </Angabe>
        {route ? (
          <Angabe icon={Route}>
            <p className="tabular-nums">
              {t('route', {
                distance: formatNumber(Math.round(route.distanceKm)),
                duration: formatDurationMinutes(Math.round(route.durationMinutes)),
              })}
            </p>
            <p className="text-xs text-muted-foreground">{t('fromHome')}</p>
          </Angabe>
        ) : null}
        {link ? (
          <Angabe icon={Globe2}>
            <a
              href={link.href}
              target="_blank"
              rel="noopener noreferrer"
              className="break-all text-brand-heading underline underline-offset-2 hover:opacity-90"
            >
              {link.label}
            </a>
          </Angabe>
        ) : null}
        <Button type="button" variant="outline" className="gap-2 max-md:h-11" onClick={onNavigation}>
          <Route className="h-4 w-4 shrink-0" aria-hidden />
          {t('navigationAdac')}
        </Button>
      </div>
    </section>
  )
}

/** Einstieg zu den Urlauben an diesem Platz (gefilterte Urlaubsliste). */
export function UrlaubeAmPlatz({ campingplatzId, anzahl }: { campingplatzId: string; anzahl: number }) {
  const t = useTranslations('campingplaetze.detail')
  return (
    <Link
      href={`/urlaube?campingplatz=${encodeURIComponent(campingplatzId)}`}
      prefetch={false}
      className={cn(
        CAMPINGPLATZ_KARTE,
        'flex items-center gap-3 px-4 py-3.5 text-sm font-medium outline-none transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-primary'
      )}
    >
      <CalendarDays className="h-4 w-4 shrink-0 text-brand-heading" aria-hidden />
      <span className="min-w-0 flex-1">{t('vacationsHere', { count: anzahl })}</span>
      <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
    </Link>
  )
}
