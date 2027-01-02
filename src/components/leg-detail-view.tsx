'use client'

import { useTranslations } from 'next-intl'
import { format, parseISO } from 'date-fns'
import { ExternalLink, ThumbsDown, ThumbsUp } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { BrandIconWell } from '@/components/brand-icon-well'
import type { Rastplatz } from '@/lib/db/types'
import type { CampingplatzRouteInfo } from '@/lib/client-route-info'
import type { TravelSegment } from '@/lib/travel-segment'
import type { LegType } from '@/lib/travel-timeline'
import {
  googleMapsWaypointLimit,
  openSegmentInAdacMaps,
  openSegmentInGoogleMaps,
  type SegmentRouteMatchOptions,
} from '@/lib/maps-export'
import { useMerkmalLabel } from '@/hooks/use-merkmal-label'
import { formatDurationMinutes } from '@/lib/stay-format'
import { dateFnsLocale, formatNumber } from '@/lib/i18n/format'

type Props = {
  segment: TravelSegment
  legType: LegType
  date: string | null
  route: CampingplatzRouteInfo | undefined
  /** Alle Rastplätze (für den Export als Zwischenziele) */
  rastplaetze: Rastplatz[]
  /** Rastplätze entlang dieses Abschnitts */
  alongRoute: Rastplatz[]
  routeMatch?: SegmentRouteMatchOptions
}

const LEG_ICON: Record<LegType, string> = {
  arrival: 'directions_car',
  transfer: 'swap_horiz',
  return: 'home',
}

/** Fahrtabschnitt im Detail: Strecke, Fahrzeit, Rastplätze, Export nach Google Maps / ADAC. */
export function LegDetailView({ segment, legType, date, route, rastplaetze, alongRoute, routeMatch }: Props) {
  const t = useTranslations('reiseplan.abschnitt')
  const tArt = useTranslations('reiseplan.abschnittsart')
  const merkmalLabel = useMerkmalLabel()
  const empfehlungen = alongRoute.filter((r) => r.bewertung === 'empfehlung')
  const noGos = alongRoute.filter((r) => r.bewertung === 'no_go')
  const fromLabel = segment.from.kind === 'home' ? t('zuhause') : segment.from.label
  const toLabel = segment.to.kind === 'home' ? t('zuhause') : segment.to.label

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start gap-3">
        <BrandIconWell icon={LEG_ICON[legType]} className="h-11 w-11" />
        <div className="min-w-0 flex-1">
          <h2 className="text-base font-semibold text-brand-heading">{tArt(legType)}</h2>
          <p className="text-sm text-muted-foreground">
            {t('vonNach', { from: fromLabel, to: toLabel })}
            {date && ` · ${format(parseISO(date), 'EEE, d. MMM yyyy', { locale: dateFnsLocale() })}`}
          </p>
        </div>
        <div className="flex gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="gap-1.5 bg-card hover:bg-muted"
            onClick={() =>
              openSegmentInGoogleMaps(
                segment,
                rastplaetze,
                googleMapsWaypointLimit(),
                routeMatch?.encodedPolyline,
                routeMatch?.routeProvider
              )
            }
          >
            <ExternalLink className="h-3.5 w-3.5" aria-hidden />
            {t('googleMaps')}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="gap-1.5 bg-card hover:bg-muted"
            onClick={() =>
              openSegmentInAdacMaps(
                segment,
                rastplaetze,
                undefined,
                routeMatch?.encodedPolyline,
                routeMatch?.routeProvider
              )
            }
          >
            <ExternalLink className="h-3.5 w-3.5" aria-hidden />
            {t('adac')}
          </Button>
        </div>
      </div>

      <dl className="grid grid-cols-3 gap-3">
        <div>
          <dt className="text-xs text-muted-foreground">{t('strecke')}</dt>
          <dd className="text-lg font-bold tabular-nums text-brand-heading">
            {route ? `${formatNumber(Math.round(route.distanceKm))} km` : '–'}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">{t('fahrzeit')}</dt>
          <dd className="text-lg font-bold tabular-nums text-brand-heading">
            {route ? formatDurationMinutes(route.durationMinutes) : '–'}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">{t('rastEmpfehlungen')}</dt>
          <dd className="text-lg font-bold tabular-nums text-brand-heading">{empfehlungen.length}</dd>
        </div>
      </dl>
      {!route && <p className="text-xs italic text-muted-foreground">{t('routeWirdBerechnet')}</p>}

      <section className="space-y-2 border-t border-subtle pt-4" aria-labelledby={`rast-${segment.id}`}>
        <h3 id={`rast-${segment.id}`} className="text-sm font-semibold text-brand-heading">
          {t('rastplaetzeStrecke')}
        </h3>
        {alongRoute.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('keineRastplaetze')}</p>
        ) : (
          <ul className="space-y-1.5">
            {empfehlungen.map((r) => (
              <li key={r.id} className="flex items-start gap-2 text-sm text-green-800 dark:text-green-400">
                <ThumbsUp className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
                <span>
                  {r.name}
                  {r.merkmale.length > 0 && (
                    <span className="text-xs opacity-80"> · {r.merkmale.slice(0, 3).map(merkmalLabel).join(' · ')}</span>
                  )}
                </span>
              </li>
            ))}
            {noGos.map((r) => (
              <li key={r.id} className="flex items-start gap-2 text-sm text-destructive">
                <ThumbsDown className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
                <span className="line-through">{r.name}</span>
                <span className="sr-only">{t('noGoSr')}</span>
              </li>
            ))}
          </ul>
        )}
        {empfehlungen.length > 0 && (
          <p className="text-xs text-muted-foreground">
            {t('zwischenziele')}
          </p>
        )}
      </section>
    </div>
  )
}
