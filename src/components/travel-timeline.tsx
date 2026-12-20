'use client'

import { useTranslations } from 'next-intl'
import Link from 'next/link'
import { useMemo, useState, type ReactNode } from 'react'
import { format, parseISO, differenceInCalendarDays } from 'date-fns'
import { Car, CheckCircle2, ChevronDown, ChevronRight, Map as MapIcon, MoreVertical, Route } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { ListTile } from '@/components/list-tile'
import { EntityThumb } from '@/components/entity-thumb'
import { StayWeather } from '@/components/stay-weather'
import { BookingStatusBadge } from '@/components/booking-status-badge'
import { SegmentRastSuggestions } from '@/components/segment-rast-suggestions'
import { LEG_LABEL, type TimelineItem } from '@/lib/travel-timeline'
import type { VacationTravelPlan } from '@/hooks/use-vacation-travel-plan'
import type { VacationCampingStay } from '@/lib/db/types'
import { campingplatzListThumbnailSrc } from '@/lib/campingplatz-photo-url'
import {
  getRastplaetzeAlongSegment,
  openSegmentInAdacMaps,
  openSegmentInGoogleMaps,
} from '@/lib/maps-export'
import { formatDurationMinutes, formatNights, formatStayDateRange, stayNights } from '@/lib/stay-format'
import { cn } from '@/lib/utils'
import { dateFnsLocale, formatNumber, formatLand } from '@/lib/i18n/format'

type PlanParts = Pick<
  VacationTravelPlan,
  | 'rastplaetze'
  | 'rastplaetzeBySegmentId'
  | 'segmentRouteMatchBySegmentId'
  | 'isRastOpen'
  | 'toggleSegmentRast'
  | 'routeForSegment'
>

type Props = {
  items: TimelineItem[]
  /** Heimatadresse hinterlegt → „zu Hause“-Beschriftungen */
  hasHome: boolean
  plan: PlanParts
  today: string
  /** Link auf die Stationsansicht */
  stationHref: (stayId: string) => string
  onStationOpen?: (stayId: string) => void
  /**
   * Desktop (Liste/Detail): Fahrtabschnitte werden ausgewählt statt aufgeklappt –
   * Rastplätze und Export stehen dann im Detailbereich.
   */
  legHref?: (segmentId: string) => string
  /** Aktuelle Auswahl `station:<id>` bzw. `abschnitt:<segmentId>` (hervorgehoben) */
  selectedKey?: string | null
  /** false = Auswahl ohne Sprung an den Seitenanfang (Desktop) */
  linkScroll?: boolean
}

function DateCell({ date }: { date: string | null }) {
  if (!date) return null
  const d = parseISO(date)
  return (
    <div className="text-right leading-tight">
      <span className="block text-sm font-bold text-brand-heading tabular-nums">
        {format(d, 'd.', { locale: dateFnsLocale() })}
      </span>
      <span className="block text-[11px] text-muted-foreground">{format(d, 'EEE', { locale: dateFnsLocale() })}</span>
    </div>
  )
}

/** Eine Zeile der Zeitleiste: Datum | Punkt auf der Linie | Inhalt */
function Row({
  date,
  dot,
  children,
}: {
  date: string | null
  dot: ReactNode
  children: ReactNode
}) {
  return (
    <li className="relative grid grid-cols-[1.75rem_1.25rem_minmax(0,1fr)] gap-x-1.5">
      <div className="pt-1">
        <DateCell date={date} />
      </div>
      <div className="relative flex justify-center pt-1.5">{dot}</div>
      <div className="min-w-0 pb-3">{children}</div>
    </li>
  )
}

const dotBase = 'relative z-10 block shrink-0 rounded-full'

/** Ab so vielen erledigten Einträgen vor „Heute“ werden sie eingeklappt. */
const COLLAPSE_PAST_MIN = 3

function LegRow({
  item,
  plan,
  href,
  selected,
}: {
  item: Extract<TimelineItem, { kind: 'leg' }>
  plan: PlanParts
  /** Auswahlmodus (Desktop): Zeile ist ein Link auf den Abschnitt */
  href?: string
  selected?: boolean
}) {
  const t = useTranslations('reiseplan.zeitleiste')
  const { segment, phase, legType } = item
  const past = phase === 'past'
  const routeMatch = plan.segmentRouteMatchBySegmentId.get(segment.id)
  const route = plan.routeForSegment(segment)
  const deduped = plan.rastplaetzeBySegmentId.get(segment.id)
  const alongRoute = useMemo(
    () => deduped ?? getRastplaetzeAlongSegment(segment, plan.rastplaetze, routeMatch),
    [deduped, segment, plan.rastplaetze, routeMatch]
  )
  const rastCount = alongRoute.length
  const empfehlungen = alongRoute.filter((r) => r.bewertung === 'empfehlung').length
  const open = !href && rastCount > 0 && plan.isRastOpen(segment.id)
  const waypointHint =
    empfehlungen > 0 ? ` ${t('empfehlungenHinweis', { count: empfehlungen })}` : ''
  const Icon = past ? CheckCircle2 : Car

  return (
    <div className={cn(selected && '-mx-2 rounded-lg bg-brand-muted px-2')}>
      <div className="flex min-h-8 items-center gap-1.5 text-xs text-muted-foreground">
        <Icon className={cn('h-4 w-4 shrink-0', !past && 'text-brand-heading')} aria-hidden />
        {href ? (
          <Link
            href={href}
            scroll={false}
            aria-current={selected ? 'true' : undefined}
            className="flex min-w-0 flex-1 flex-wrap items-center gap-x-1.5 gap-y-0.5 rounded-md py-1 text-left hover:text-foreground"
          >
            <span className="font-medium text-foreground/80">{LEG_LABEL[legType]}</span>
            {route ? (
              <span className="whitespace-nowrap tabular-nums">
                {t('distanzDauer', {
                  distance: formatNumber(Math.round(route.distanceKm)),
                  duration: formatDurationMinutes(route.durationMinutes),
                })}
              </span>
            ) : (
              <span className="italic">{t('routeWirdBerechnet')}</span>
            )}
            {rastCount > 0 && (
              <span
                className={cn(
                  'inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[11px] font-medium text-brand-heading',
                  selected ? 'bg-card' : 'bg-brand-muted'
                )}
              >
                <span aria-hidden>{t('parkSymbol')}</span>
                <span className="sr-only">{t('rastplaetzeSr')}</span> {rastCount}
              </span>
            )}
            <ChevronRight className="ml-auto h-3.5 w-3.5 shrink-0" aria-hidden />
          </Link>
        ) : (
          <button
            type="button"
            disabled={rastCount === 0}
            onClick={() => plan.toggleSegmentRast(segment.id)}
            aria-expanded={rastCount > 0 ? open : undefined}
            className={cn(
              'flex min-w-0 flex-1 flex-wrap items-center gap-x-1.5 gap-y-0.5 rounded-md py-1 text-left',
              rastCount > 0 && 'cursor-pointer hover:text-foreground'
            )}
          >
            <span className="font-medium text-foreground/80">{LEG_LABEL[legType]}</span>
            {route ? (
              <span className="whitespace-nowrap tabular-nums">
                {t('distanzDauer', {
                  distance: formatNumber(Math.round(route.distanceKm)),
                  duration: formatDurationMinutes(route.durationMinutes),
                })}
              </span>
            ) : (
              <span className="italic">{t('routeWirdBerechnet')}</span>
            )}
            {rastCount > 0 && (
              <span className="inline-flex items-center gap-0.5 rounded-full bg-brand-muted px-1.5 py-0.5 text-[11px] font-medium text-brand-heading">
                <span aria-hidden>{t('parkSymbol')}</span>
                <span className="sr-only">{t('rastplaetzeSr')}</span> {rastCount}
                <ChevronRight
                  className={cn('h-3 w-3 transition-transform', open && 'rotate-90')}
                  aria-hidden
                />
              </span>
            )}
          </button>
        )}
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 w-7 shrink-0 p-0 text-muted-foreground"
              aria-label={`Routenoptionen ${LEG_LABEL[legType]}`}
            >
              <MoreVertical className="h-4 w-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="z-30">
            <DropdownMenuItem
              onSelect={() =>
                openSegmentInGoogleMaps(
                  segment,
                  plan.rastplaetze,
                  undefined,
                  routeMatch?.encodedPolyline,
                  routeMatch?.routeProvider
                )
              }
            >
              <MapIcon className="h-4 w-4 mr-2" />
              {t('googleMaps')}{waypointHint}
            </DropdownMenuItem>
            <DropdownMenuItem
              onSelect={() =>
                openSegmentInAdacMaps(
                  segment,
                  plan.rastplaetze,
                  undefined,
                  routeMatch?.encodedPolyline,
                  routeMatch?.routeProvider
                )
              }
            >
              <Route className="h-4 w-4 mr-2" />
              {t('adacRoutenplanung')}{waypointHint}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      {open && (
        <SegmentRastSuggestions
          segment={segment}
          rastplaetze={plan.rastplaetze}
          routeMatch={routeMatch}
          rastplaetzeAlongRoute={alongRoute}
        />
      )}
    </div>
  )
}

function StayRow({
  item,
  today,
  href,
  onOpen,
  selected,
  linkScroll = true,
  focus = false,
}: {
  item: Extract<TimelineItem, { kind: 'stay' }>
  today: string
  href: string
  onOpen?: () => void
  selected?: boolean
  linkScroll?: boolean
  /** Laufende bzw. nächste Station: volle Wetterleiste, sonst eine Zeile */
  focus?: boolean
}) {
  const t = useTranslations('reiseplan.zeitleiste')
  const { stay, state } = item
  const cp = stay.campingplatz
  const nights = stayNights(stay.start_datum, stay.end_datum)
  const past = state === 'past'
  const showWeather = !past && hasUpcomingWeather(stay, today)
  const remaining =
    state === 'current' && stay.end_datum
      ? Math.max(0, differenceInCalendarDays(parseISO(stay.end_datum.slice(0, 10)), parseISO(today)))
      : null

  if (past) {
    return (
      <ListTile className={cn('p-0 overflow-hidden', selected && 'ring-2 ring-primary')}>
        <Link
          href={href}
          onClick={onOpen}
          scroll={linkScroll}
          aria-current={selected ? 'true' : undefined}
          className="flex items-center gap-3 px-3 py-2 transition-colors hover:bg-muted/60"
        >
          <EntityThumb src={campingplatzListThumbnailSrc(cp)} className="h-8 w-8" />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-medium text-muted-foreground">{cp.name}</span>
            <span className="block text-xs text-muted-foreground">
              {formatStayDateRange(stay.start_datum, stay.end_datum)}
              {nights > 0 && ` · ${formatNights(nights)}`}
            </span>
          </span>
          <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
        </Link>
      </ListTile>
    )
  }

  return (
    <ListTile
      className={cn(
        'relative p-0 overflow-hidden',
        cp.is_archived && 'bg-muted/60',
        selected && 'ring-2 ring-primary'
      )}
    >
      {/* Ganze Kachel inkl. Wetter ist der Link – flex-col, damit der Wetter-Abstand nicht aus dem Link herauskollabiert */}
      <Link
        href={href}
        onClick={onOpen}
        scroll={linkScroll}
        aria-current={selected ? 'true' : undefined}
        className="flex flex-col transition-colors hover:bg-muted/60"
      >
        <div className="flex items-start gap-3 px-3 py-2.5">
        <EntityThumb src={campingplatzListThumbnailSrc(cp)} />
        <span className="min-w-0 flex-1 space-y-0.5">
          <span className="block truncate text-sm font-semibold">{cp.name}</span>
          <span className="block truncate text-xs text-muted-foreground">
            {[cp.ort, formatLand(cp.land)].filter(Boolean).join(', ')}
          </span>
          <span className="block text-xs font-medium text-brand-heading">
            {formatStayDateRange(stay.start_datum, stay.end_datum)}
            {nights > 0 && ` · ${formatNights(nights)}`}
          </span>
          <span className="flex flex-wrap gap-1.5 pt-1">
            <BookingStatusBadge status={stay.buchungsstatus} />
            {stay.platznummer && (
              <span className="inline-flex items-center rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-foreground">
                {t('platz', { nummer: stay.platznummer })}
              </span>
            )}
            {remaining != null && (
              <span className="inline-flex items-center rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-foreground">
                {remaining === 0 ? t('abreisetag') : t('noch', { naechte: formatNights(remaining) })}
              </span>
            )}
            {Boolean(stay.buchung_abreise_extra_tag) && (
              <span className="inline-flex items-center rounded-full bg-brand-orange/15 text-accent-orange px-2 py-0.5 text-[11px] font-medium">
                {t('plusEinTag')}
              </span>
            )}
          </span>
        </span>
        <ChevronRight className="mt-1 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
        </div>
        {showWeather && (
          <StayWeather
            lat={cp.lat}
            lng={cp.lng}
            start={stay.start_datum}
            end={stay.end_datum}
            variant={focus ? 'compact' : 'line'}
            className="mx-3 mb-5"
          />
        )}
      </Link>
      {showWeather && (
        // Quellenhinweis (CC BY 4.0) direkt bei den Daten – außerhalb des Links, kein verschachteltes <a>
        <a
          href="https://open-meteo.com/"
          target="_blank"
          rel="noopener noreferrer"
          className="absolute bottom-1 right-3 text-[10px] leading-none text-muted-foreground hover:underline"
        >
          {t('wetterQuelle')}
        </a>
      )}
    </ListTile>
  )
}

function hasUpcomingWeather(stay: VacationCampingStay, today: string) {
  const cp = stay.campingplatz
  return cp.lat != null && cp.lng != null && Boolean(stay.start_datum) && !!stay.end_datum && stay.end_datum.slice(0, 10) >= today
}

/**
 * Reiseplan als Zeitleiste (Datum links, Linie mit Punkten, Inhalt rechts).
 * Erledigtes ist kompakt und gedämpft, „Heute“ orange markiert.
 */
export function TravelTimeline({
  items,
  hasHome,
  plan,
  today,
  stationHref,
  onStationOpen,
  legHref,
  selectedKey = null,
  linkScroll = true,
}: Props) {
  const t = useTranslations('reiseplan.zeitleiste')
  const focusStayId =
    items.find((i): i is Extract<TimelineItem, { kind: 'stay' }> => i.kind === 'stay' && i.state !== 'past')
      ?.stay.id ?? null

  // Lange laufende Reise: Erledigtes vor „Heute“ einklappbar (ausgewählte Einträge bleiben sichtbar)
  const [showPast, setShowPast] = useState(false)
  const todayIdx = items.findIndex((i) => i.kind === 'today')
  const selectedIsPast =
    selectedKey != null &&
    items.slice(0, Math.max(todayIdx, 0)).some(
      (i) =>
        (i.kind === 'stay' && selectedKey === `station:${i.stay.id}`) ||
        (i.kind === 'leg' && selectedKey === `abschnitt:${i.segment.id}`)
    )
  const canCollapsePast = todayIdx > COLLAPSE_PAST_MIN
  const pastHidden = canCollapsePast && !showPast && !selectedIsPast
  const pastCount = Math.max(todayIdx, 0)

  // Datum nur anzeigen, wenn es sich vom vorherigen (sichtbaren) Eintrag unterscheidet
  let lastDate: string | null = null
  const visible = (pastHidden ? items.slice(todayIdx) : items).map((item) => {
    const date = 'date' in item && item.kind !== 'today' ? item.date : null
    const shown = date && date !== lastDate ? date : null
    if (date) lastDate = date
    return { item, shown }
  })

  return (
    <div>
      <ol className="relative before:absolute before:bottom-4 before:left-[calc(1.75rem+0.375rem+0.625rem-1px)] before:top-3 before:w-0.5 before:bg-border">
        {canCollapsePast && !selectedIsPast && (
          <Row date={null} dot={<span className={cn(dotBase, 'mt-1 h-2.5 w-2.5 bg-border')} />}>
            <button
              type="button"
              onClick={() => setShowPast((v) => !v)}
              aria-expanded={!pastHidden}
              className="flex items-center gap-1.5 rounded-md py-0.5 text-xs font-medium text-muted-foreground hover:text-foreground"
            >
              <CheckCircle2 className="h-4 w-4" aria-hidden />
              {pastHidden ? `${pastCount} erledigte Einträge anzeigen` : 'Erledigtes ausblenden'}
              <ChevronDown
                className={cn('h-3.5 w-3.5 transition-transform', !pastHidden && 'rotate-180')}
                aria-hidden
              />
            </button>
          </Row>
        )}
        {visible.map(({ item, shown }) => {
          switch (item.kind) {
            case 'departure':
            case 'home-arrival': {
              const label =
                item.kind === 'departure'
                  ? hasHome
                    ? 'Abfahrt zu Hause'
                    : 'Abfahrt'
                  : hasHome
                    ? 'Ankunft zu Hause'
                    : 'Reiseende'
              return (
                <Row
                  key={item.key}
                  date={shown}
                  dot={
                    <span
                      className={cn(
                        dotBase,
                        'h-3.5 w-3.5 border-[3px] bg-card',
                        item.past ? 'border-border' : 'border-primary'
                      )}
                    />
                  }
                >
                  <p
                    className={cn(
                      'flex items-center gap-1.5 pt-0.5 text-sm font-semibold',
                      item.past ? 'text-muted-foreground' : 'text-foreground'
                    )}
                  >
                    {item.past && <CheckCircle2 className="h-4 w-4" aria-hidden />}
                    {label}
                  </p>
                </Row>
              )
            }
            case 'today':
              return (
                <Row
                  key={item.key}
                  date={null}
                  dot={
                    <span
                      className={cn(dotBase, 'h-3 w-3 bg-brand-orange ring-4 ring-brand-orange/25')}
                    />
                  }
                >
                  <p className="flex items-center gap-2 pt-px text-[11px] font-bold uppercase tracking-wide text-accent-orange">
                    {t('heute', { date: format(parseISO(item.date), 'EEE, d. MMM', { locale: dateFnsLocale() }) })}
                    <span className="h-0.5 flex-1 rounded bg-brand-orange/40" aria-hidden />
                  </p>
                </Row>
              )
            case 'same-place':
              return (
                <Row
                  key={item.key}
                  date={null}
                  dot={<span className={cn(dotBase, 'mt-1 h-2 w-2 bg-border')} />}
                >
                  <p className="pt-0.5 text-xs italic text-muted-foreground">{t('selberPlatz')}</p>
                </Row>
              )
            case 'leg':
              return (
                <Row
                  key={item.key}
                  date={shown}
                  dot={
                    <span
                      className={cn(
                        dotBase,
                        'mt-1 h-2.5 w-2.5 border-2 bg-card',
                        item.phase === 'past' ? 'border-border' : 'border-primary'
                      )}
                    />
                  }
                >
                  <LegRow
                    item={item}
                    plan={plan}
                    href={legHref?.(item.segment.id)}
                    selected={selectedKey === `abschnitt:${item.segment.id}`}
                  />
                </Row>
              )
            case 'stay':
              return (
                <Row
                  key={item.key}
                  date={shown}
                  dot={
                    <span
                      className={cn(
                        dotBase,
                        'mt-0.5 h-3.5 w-3.5',
                        item.state === 'past' ? 'bg-border' : 'bg-primary'
                      )}
                    />
                  }
                >
                  <StayRow
                    item={item}
                    today={today}
                    href={stationHref(item.stay.id)}
                    onOpen={onStationOpen ? () => onStationOpen(item.stay.id) : undefined}
                    selected={selectedKey === `station:${item.stay.id}`}
                    linkScroll={linkScroll}
                    focus={item.stay.id === focusStayId}
                  />
                </Row>
              )
          }
        })}
      </ol>
    </div>
  )
}
