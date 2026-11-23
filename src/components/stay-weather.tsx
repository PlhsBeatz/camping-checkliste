'use client'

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
import { de } from 'date-fns/locale'
import { fetchApiData } from '@/lib/api-query'
import { queryKeys } from '@/lib/query-keys'
import { useAppCalendarDay } from '@/hooks/use-app-calendar-day'
import {
  describeWeatherCode,
  forecastAvailableFrom,
  roundWeatherCoord,
  weatherPackingHints,
  type WeatherForecastResult,
  type WeatherKind,
} from '@/lib/weather'
import { cn } from '@/lib/utils'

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
}

function formatDay(date: string): string {
  return format(parseISO(date), 'EEE d.M.', { locale: de })
}

/**
 * Wettervorhersage (Open-Meteo) für einen Aufenthalt (#258).
 * Vor dem Vorhersagehorizont nur ein Hinweis, vergangene Aufenthalte ohne Anzeige.
 */
export function StayWeather({ lat, lng, start, end, className }: Props) {
  const today = useAppCalendarDay()
  const hasInput = lat != null && lng != null && Boolean(start) && Boolean(end)
  const isPast = hasInput && end! < today
  const availableFrom = hasInput ? forecastAvailableFrom(start!) : null
  const tooEarly = availableFrom != null && today < availableFrom
  const enabled = hasInput && !isPast && !tooEarly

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
      fetchApiData<WeatherForecastResult>(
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

  if (tooEarly) {
    return (
      <p className={cn('text-xs text-muted-foreground', className)}>
        Wettervorhersage ab {format(parseISO(availableFrom!), 'd. MMMM', { locale: de })}
      </p>
    )
  }

  if (query.isPending) {
    return (
      <div
        className={cn('h-[68px] rounded-lg bg-muted/50 animate-pulse', className)}
        role="status"
        aria-label="Wettervorhersage wird geladen"
      />
    )
  }

  if (query.isError) {
    return (
      <p className={cn('text-xs text-muted-foreground', className)}>
        Wettervorhersage gerade nicht verfügbar.
      </p>
    )
  }

  const days = query.data.days
  if (days.length === 0) return null
  const hints = weatherPackingHints(days)

  return (
    <section className={cn('space-y-2', className)} aria-label="Wettervorhersage">
      <ul className="flex gap-1.5 overflow-x-auto pb-1 -mx-1 px-1">
        {days.map((d) => {
          const { kind, label } = describeWeatherCode(d.code)
          const Icon = KIND_ICONS[kind]
          return (
            <li
              key={d.date}
              className="shrink-0 w-[72px] rounded-lg border border-subtle bg-card px-1.5 py-1.5 text-center"
            >
              <div className="text-[11px] text-muted-foreground capitalize">
                {formatDay(d.date)}
              </div>
              <Icon className="mx-auto my-1 h-5 w-5 text-brand-heading" aria-hidden />
              <span className="sr-only">{label}</span>
              <div className="text-xs font-medium tabular-nums">
                {d.tempMax != null ? `${Math.round(d.tempMax)}°` : '–'}
                <span className="text-muted-foreground">
                  {' / '}
                  {d.tempMin != null ? `${Math.round(d.tempMin)}°` : '–'}
                </span>
              </div>
              {d.precipitationProbability != null && d.precipitationProbability >= 20 && (
                <div className="text-[11px] text-muted-foreground tabular-nums">
                  {Math.round(d.precipitationProbability)} % Regen
                </div>
              )}
            </li>
          )
        })}
      </ul>
      {hints.length > 0 && (
        <ul className="flex flex-wrap gap-1.5">
          {hints.map((h) => (
            <li
              key={h}
              className="rounded-full bg-accent-orange/15 text-accent-orange px-2 py-0.5 text-[11px] font-medium"
            >
              {h}
            </li>
          ))}
        </ul>
      )}
      <p className="text-[10px] text-muted-foreground">
        Wetterdaten:{' '}
        <a
          href="https://open-meteo.com/"
          target="_blank"
          rel="noopener noreferrer"
          className="underline underline-offset-2"
        >
          Open-Meteo
        </a>
      </p>
    </section>
  )
}
