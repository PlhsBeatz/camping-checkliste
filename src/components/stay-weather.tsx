'use client'

import { useTranslations } from 'next-intl'
import { useQuery } from '@tanstack/react-query'
import {
  Cloud,
  CloudDrizzle,
  CloudFog,
  CloudLightning,
  CloudRain,
  CloudSnow,
  CloudSun,
  Sun,
  type LucideIcon,
} from 'lucide-react'
import { format, parseISO } from 'date-fns'
import { fetchApiData } from '@/lib/api-query'
import { queryKeys } from '@/lib/query-keys'
import { useAppCalendarDay } from '@/hooks/use-app-calendar-day'
import { useGeraeteSchalter } from '@/hooks/use-geraete-schalter'
import {
  climatePackingHints,
  describeWeatherCode,
  forecastAvailableFrom,
  roundWeatherCoord,
  weatherPackingHints,
  type WeatherClimate,
  type WeatherDay,
  type WeatherHint,
  type WeatherKind,
  type WeatherResult,
} from '@/lib/weather'
import { cn } from '@/lib/utils'
import { dateFnsLocale } from '@/lib/i18n/format'

const KIND_ICONS: Record<WeatherKind, LucideIcon> = {
  clear: Sun,
  partly: CloudSun,
  cloudy: Cloud,
  fog: CloudFog,
  drizzle: CloudDrizzle,
  rain: CloudRain,
  snow: CloudSnow,
  thunder: CloudLightning,
}

type Props = {
  lat: number | null | undefined
  lng: number | null | undefined
  start: string | null
  end: string | null
  className?: string
  /**
   * compact: Tagesleiste (max. 5 Tage ab heute) bzw. Klima-Einzeiler – Fokus-Station im Reiseplan.
   * line: immer nur eine Zeile (Vorhersage zusammengefasst oder Klimamittel) – weitere Stationen.
   */
  variant?: 'full' | 'compact' | 'line'
}

function formatDay(date: string): string {
  return format(parseISO(date), 'EEE d.M.', { locale: dateFnsLocale() })
}

function HintChips({ hints }: { hints: WeatherHint[] }) {
  const t = useTranslations('reiseplan.wetter.packhinweis')
  if (hints.length === 0) return null
  return (
    <ul className="flex flex-wrap gap-1.5">
      {hints.map((h) => (
        <li
          key={h}
          className="rounded-full bg-brand-orange/15 text-accent-orange px-2 py-0.5 text-[11px] font-medium"
        >
          {t(h)}
        </li>
      ))}
    </ul>
  )
}

function Attribution() {
  const t = useTranslations('reiseplan.wetter')
  return (
    <p className="text-right text-[10px] leading-none text-muted-foreground">
      <a
        href="https://open-meteo.com/"
        target="_blank"
        rel="noopener noreferrer"
        className="hover:underline"
      >
        {t('quelle')}
      </a>
    </p>
  )
}

const fmtDeg = (n: number | null) => (n == null ? '–' : `${Math.round(n)}°`)

/** Klimamittel der Vorjahre für Reisen außerhalb der 16-Tage-Vorhersage. */
function ClimateSummary({
  climate,
  availableFrom,
  showHints,
}: {
  climate: WeatherClimate
  availableFrom: string
  showHints: boolean
}) {
  const t = useTranslations('reiseplan.wetter')
  const rainDays =
    climate.rainDayShare != null ? Math.round(climate.rainDayShare * climate.tripDays) : null
  return (
    <section className="space-y-2" aria-label="Klimamittel">
      <div className="rounded-lg border border-subtle bg-card px-3 py-2 space-y-1.5">
        <div className="flex items-baseline justify-between gap-2">
          <span className="text-xs font-medium text-brand-heading">
            {t('typischTitel')}
          </span>
          <span className="text-[11px] text-muted-foreground shrink-0">
            {t('jahre', { from: climate.fromYear, to: climate.toYear })}
          </span>
        </div>
        <dl className="grid grid-cols-2 sm:grid-cols-4 gap-x-3 gap-y-1 text-xs">
          <div>
            <dt className="text-muted-foreground">{t('tagsNachts')}</dt>
            <dd className="font-medium tabular-nums">
              {fmtDeg(climate.avgTempMax)} / {fmtDeg(climate.avgTempMin)}
            </dd>
          </div>
          {rainDays != null && (
            <div>
              <dt className="text-muted-foreground">{t('regentage')}</dt>
              <dd className="font-medium tabular-nums">
                {t('regentageWert', { rain: rainDays, total: climate.tripDays })}
              </dd>
            </div>
          )}
          {climate.avgSunshineHours != null && (
            <div>
              <dt className="text-muted-foreground">{t('sonne')}</dt>
              <dd className="font-medium tabular-nums">
                {t('sonneWert', { hours: Math.round(climate.avgSunshineHours) })}
              </dd>
            </div>
          )}
          {climate.extremeMax != null && climate.extremeMin != null && (
            <div>
              <dt className="text-muted-foreground">{t('spanne')}</dt>
              <dd className="font-medium tabular-nums">
                {t('spanneWert', { min: fmtDeg(climate.extremeMin), max: fmtDeg(climate.extremeMax) })}
              </dd>
            </div>
          )}
        </dl>
        <p className="text-[11px] text-muted-foreground">
          {t('vorhersageAb', {
            date: format(parseISO(availableFrom), 'd. MMMM', { locale: dateFnsLocale() }),
          })}
        </p>
      </div>
      {showHints && <HintChips hints={climatePackingHints(climate)} />}
      <Attribution />
    </section>
  )
}

function CompactClimate({ climate, className }: { climate: WeatherClimate; className?: string }) {
  const t = useTranslations('reiseplan.wetter')
  const rainDays =
    climate.rainDayShare != null ? Math.round(climate.rainDayShare * climate.tripDays) : null
  const parts = [t('kompaktTemp', { max: fmtDeg(climate.avgTempMax), min: fmtDeg(climate.avgTempMin) })]
  if (rainDays != null) parts.push(t('kompaktRegen', { count: rainDays }))
  if (climate.avgSunshineHours != null) parts.push(t('kompaktSonne', { hours: Math.round(climate.avgSunshineHours) }))
  return (
    <p className={cn('flex items-start gap-1.5 text-xs text-muted-foreground', className)}>
      <CloudSun className="mt-px h-4 w-4 shrink-0 text-brand-heading" aria-hidden />
      <span>
        <span className="font-medium text-foreground">{t('typisch')}</span> {parts.join(' · ')}
        <span className="sr-only"> {t('typischSr')}</span>
      </span>
    </p>
  )
}

/** Vorhersage als eine Zeile: Spanne Tag/Nacht und Regentage (für weitere Stationen im Reiseplan). */
function ForecastLine({ days, today, className }: { days: WeatherDay[]; today: string; className?: string }) {
  const t = useTranslations('reiseplan.wetter')
  const upcoming = days.filter((d) => d.date >= today)
  if (upcoming.length === 0) return null
  const range = (vals: (number | null)[]) => {
    const nums = vals.filter((v): v is number => v != null).map((v) => Math.round(v))
    if (nums.length === 0) return '–'
    const lo = Math.min(...nums)
    const hi = Math.max(...nums)
    return lo === hi ? `${lo}°` : t('spanneWert', { min: `${lo}°`, max: `${hi}°` })
  }
  const rainDays = upcoming.filter((d) => (d.precipitationProbability ?? 0) >= 50).length
  const parts = [
    t('zeileTags', { range: range(upcoming.map((d) => d.tempMax)) }),
    t('zeileNachts', { range: range(upcoming.map((d) => d.tempMin)) }),
  ]
  if (rainDays > 0) parts.push(t('zeileRegentage', { count: rainDays }))
  return (
    <p className={cn('flex items-start gap-1.5 text-xs text-muted-foreground', className)}>
      <CloudSun className="mt-px h-4 w-4 shrink-0 text-brand-heading" aria-hidden />
      <span>
        <span className="font-medium text-foreground">{t('vorhersage')}</span> {parts.join(' · ')}
        <span className="sr-only"> {t('vorhersageSr')}</span>
      </span>
    </p>
  )
}

/** Bis zu 5 Tage ab heute als schmale Leiste; Details im Stations-Tab „Wetter“. */
function CompactForecast({
  days,
  today,
  className,
}: {
  days: WeatherDay[]
  today: string
  className?: string
}) {
  const t = useTranslations('reiseplan.wetter')
  const upcoming = days.filter((d) => d.date >= today).slice(0, 5)
  if (upcoming.length === 0) return null
  return (
    <ul className={cn('flex gap-1.5', className)} aria-label="Wettervorhersage (Open-Meteo)">
      {upcoming.map((d) => {
        const { kind, text } = describeWeatherCode(d.code)
        const Icon = KIND_ICONS[kind]
        return (
          <li
            key={d.date}
            className="min-w-0 max-w-[5.5rem] flex-1 rounded-lg border border-subtle bg-card px-1 py-1 text-center"
          >
            <div className="truncate text-[11px] text-muted-foreground capitalize">
              {format(parseISO(d.date), 'EEE d.', { locale: dateFnsLocale() })}
            </div>
            <Icon className="mx-auto my-0.5 h-4 w-4 text-brand-heading" aria-hidden />
            <span className="sr-only">{t(`lage.${text}`)}</span>
            <div className="text-xs font-medium leading-tight tabular-nums">
              {d.tempMax != null ? `${Math.round(d.tempMax)}°` : '–'}
            </div>
            <div className="text-[11px] leading-tight text-muted-foreground tabular-nums">
              <span className="sr-only">{t('nachtsSr')} </span>
              {d.tempMin != null ? `${Math.round(d.tempMin)}°` : '–'}
            </div>
          </li>
        )
      })}
    </ul>
  )
}

/**
 * Wetter (Open-Meteo) für einen Aufenthalt (#258): Tagesvorhersage innerhalb von 16 Tagen,
 * sonst Klimamittel der Vorjahre. Vergangene Aufenthalte ohne Anzeige.
 */
export function StayWeather({ lat, lng, start, end, className, variant = 'full' }: Props) {
  const t = useTranslations('reiseplan.wetter')
  const compact = variant !== 'full'
  const today = useAppCalendarDay()
  const [showHints] = useGeraeteSchalter('wetterPackhinweise')
  const hasInput = lat != null && lng != null && Boolean(start) && Boolean(end)
  const isPast = hasInput && end! < today
  const availableFrom = hasInput ? forecastAvailableFrom(start!) : null
  const enabled = hasInput && !isPast

  const query = useQuery({
    queryKey: enabled
      ? queryKeys.weather.forecast(
          roundWeatherCoord(lat!),
          roundWeatherCoord(lng!),
          start!,
          end!
        )
      : ['weather', 'disabled'],
    queryFn: () =>
      fetchApiData<WeatherResult>(
        `/api/weather?${new URLSearchParams({
          lat: String(roundWeatherCoord(lat!)),
          lng: String(roundWeatherCoord(lng!)),
          start: start!,
          end: end!,
        }).toString()}`
      ),
    enabled,
    staleTime: 30 * 60 * 1000,
    retry: 1,
  })

  if (!hasInput || isPast) return null

  if (query.isPending) {
    return (
      <div
        className={cn(
          variant === 'line' ? 'h-5' : compact ? 'h-[60px]' : 'h-[68px]',
          'rounded-lg bg-muted/50 animate-pulse',
          className
        )}
        role="status"
        aria-label={t('laedt')}
      />
    )
  }

  if (query.isError) {
    if (compact) return null
    return (
      <p className={cn('text-xs text-muted-foreground', className)}>
        {t('nichtVerfuegbar')}
      </p>
    )
  }

  if (query.data.kind === 'climate') {
    if (!query.data.climate) return null
    if (compact) return <CompactClimate climate={query.data.climate} className={className} />
    return (
      <div className={className}>
        <ClimateSummary
          climate={query.data.climate}
          availableFrom={availableFrom!}
          showHints={showHints}
        />
      </div>
    )
  }

  const days: WeatherDay[] = query.data.days
  if (days.length === 0) return null
  if (variant === 'line') return <ForecastLine days={days} today={today} className={className} />
  if (compact) return <CompactForecast days={days} today={today} className={className} />
  const hints = showHints ? weatherPackingHints(days) : []

  return (
    <section className={cn('space-y-2', className)} aria-label="Wettervorhersage">
      <h3 className="text-xs font-medium text-brand-heading">{t('vorhersageTitel')}</h3>
      {/* Umbrechen statt seitlich scrollen – keine geschachtelte Scrollleiste */}
      <ul className="grid grid-cols-[repeat(auto-fill,minmax(4.5rem,1fr))] gap-1.5">
        {days.map((d) => {
          const { kind, text } = describeWeatherCode(d.code)
          const Icon = KIND_ICONS[kind]
          return (
            <li
              key={d.date}
              className="min-w-0 rounded-lg border border-subtle bg-card px-1.5 py-1.5 text-center"
            >
              <div className="text-[11px] text-muted-foreground capitalize">
                {formatDay(d.date)}
              </div>
              <Icon className="mx-auto my-1 h-5 w-5 text-brand-heading" aria-hidden />
              <span className="sr-only">{t(`lage.${text}`)}</span>
              <div className="text-xs font-medium tabular-nums">
                {d.tempMax != null ? `${Math.round(d.tempMax)}°` : '–'}
                <span className="text-muted-foreground">
                  {' / '}
                  {d.tempMin != null ? `${Math.round(d.tempMin)}°` : '–'}
                </span>
              </div>
              {d.precipitationProbability != null && d.precipitationProbability >= 20 && (
                <div className="text-[11px] text-muted-foreground tabular-nums">
                  {t('regenProzent', { percent: Math.round(d.precipitationProbability) })}
                </div>
              )}
            </li>
          )
        })}
      </ul>
      <HintChips hints={hints} />
      <Attribution />
    </section>
  )
}
