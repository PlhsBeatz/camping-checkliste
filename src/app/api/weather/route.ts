import { NextResponse } from 'next/server'
import { z } from 'zod'
import { ApiError, withAuth } from '@/lib/api-handler'
import { getEdgeCache } from '@/lib/edge-cache'
import { logger } from '@/lib/logger'
import {
  CLIMATE_YEARS,
  WEATHER_FORECAST_DAYS,
  buildOpenMeteoArchiveUrl,
  buildOpenMeteoForecastUrl,
  climateWindows,
  computeClimate,
  filterWeatherDays,
  parseOpenMeteoDaily,
  roundWeatherCoord,
  tripDayCount,
  type WeatherClimate,
  type WeatherDay,
  type WeatherResult,
} from '@/lib/weather'

/** Vorhersage ändert sich mehrmals täglich – 3 h im Edge-Cache reichen. */
const CACHE_SECONDS = 3 * 60 * 60
/** Klimamittel beruht auf abgeschlossenen Jahren – ändert sich nur zum Jahreswechsel. */
const CLIMATE_CACHE_SECONDS = 30 * 24 * 60 * 60

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Datum im Format JJJJ-MM-TT')

const weatherQuery = z
  .object({
    lat: z.coerce.number().min(-90).max(90),
    lng: z.coerce.number().min(-180).max(180),
    start: isoDate,
    end: isoDate,
  })
  .refine((q) => q.start <= q.end, { message: 'start nach end', path: ['end'] })

function cacheKey(lat: number, lng: number): Request {
  return new Request(
    `https://camping-checkliste.weather-cache/${roundWeatherCoord(lat)}/${roundWeatherCoord(lng)}`,
    { method: 'GET' }
  )
}

async function loadForecastDays(lat: number, lng: number): Promise<WeatherDay[]> {
  const edgeCache = getEdgeCache()
  const key = cacheKey(lat, lng)
  if (edgeCache) {
    try {
      const cached = await edgeCache.match(key)
      if (cached) return (await cached.json()) as WeatherDay[]
    } catch {
      // Cache-Fehler ignorieren – dann frisch laden
    }
  }

  const res = await fetch(buildOpenMeteoForecastUrl(lat, lng), {
    signal: AbortSignal.timeout(6_000),
  })
  if (!res.ok) {
    logger.warn('Open-Meteo antwortet nicht ok', undefined, { status: res.status })
    throw new ApiError(502, 'upstream', 'Wetterdienst nicht erreichbar')
  }
  const days = parseOpenMeteoDaily(await res.json())

  if (edgeCache && days.length > 0) {
    try {
      await edgeCache.put(
        key,
        new Response(JSON.stringify(days), {
          headers: {
            'Content-Type': 'application/json',
            'Cache-Control': `public, max-age=${CACHE_SECONDS}, s-maxage=${CACHE_SECONDS}`,
          },
        })
      )
    } catch {
      // ignorieren
    }
  }
  return days
}

async function loadClimate(
  lat: number,
  lng: number,
  start: string,
  end: string
): Promise<WeatherClimate | null> {
  const currentYear = new Date().getUTCFullYear()
  const tripDays = tripDayCount(start, end)
  const windows = climateWindows(start, end, currentYear)
  const edgeCache = getEdgeCache()
  const key = new Request(
    `https://camping-checkliste.weather-cache/climate/y${CLIMATE_YEARS}/${roundWeatherCoord(lat)}/${roundWeatherCoord(lng)}/${start.slice(5)}/${tripDays}/${currentYear}`,
    { method: 'GET' }
  )
  if (edgeCache) {
    try {
      const cached = await edgeCache.match(key)
      if (cached) return (await cached.json()) as WeatherClimate | null
    } catch {
      // ignorieren
    }
  }

  const res = await fetch(
    buildOpenMeteoArchiveUrl(lat, lng, windows[0]!.start, windows[windows.length - 1]!.end),
    { signal: AbortSignal.timeout(8_000) }
  )
  if (!res.ok) {
    logger.warn('Open-Meteo-Archiv antwortet nicht ok', undefined, { status: res.status })
    throw new ApiError(502, 'upstream', 'Wetterdienst nicht erreichbar')
  }
  const climate = computeClimate(await res.json(), windows, tripDays)

  if (edgeCache && climate) {
    try {
      await edgeCache.put(
        key,
        new Response(JSON.stringify(climate), {
          headers: {
            'Content-Type': 'application/json',
            'Cache-Control': `public, max-age=${CLIMATE_CACHE_SECONDS}, s-maxage=${CLIMATE_CACHE_SECONDS}`,
          },
        })
      )
    } catch {
      // ignorieren
    }
  }
  return climate
}

/** Letzter Tag mit Vorhersage (UTC, konservativ – Open-Meteo rechnet in Ortszeit). */
function forecastHorizon(): string {
  const d = new Date()
  d.setUTCDate(d.getUTCDate() + WEATHER_FORECAST_DAYS - 1)
  return d.toISOString().slice(0, 10)
}

/**
 * GET /api/weather?lat=&lng=&start=&end=
 * Tagesvorhersage (Open-Meteo) für einen Campingplatz im Reisezeitraum (#258).
 * Liegt der Reisebeginn hinter dem 16-Tage-Horizont: Klimamittel der letzten 10 Jahre
 * für dieselben Kalendertage (Open-Meteo-Archiv).
 * Antworten werden im Edge-Cache gehalten (Free-Tier, keine D1-Abfrage).
 */
export const GET = withAuth(
  async ({ query }) => {
    let data: WeatherResult
    try {
      if (query.start > forecastHorizon()) {
        // Reise liegt außerhalb der Vorhersage → Klimamittel der Vorjahre
        data = {
          kind: 'climate',
          climate: await loadClimate(query.lat, query.lng, query.start, query.end),
        }
      } else {
        const days = await loadForecastDays(query.lat, query.lng)
        data = { kind: 'forecast', ...filterWeatherDays(days, query.start, query.end) }
      }
    } catch (error) {
      if (error instanceof ApiError) throw error
      logger.warn('Open-Meteo nicht erreichbar', error)
      throw new ApiError(502, 'upstream', 'Wetterdienst nicht erreichbar')
    }
    const out = NextResponse.json({ success: true, data })
    out.headers.set('Cache-Control', 'private, max-age=1800')
    return out
  },
  { route: 'GET /api/weather', query: weatherQuery }
)
