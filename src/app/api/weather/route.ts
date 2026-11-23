import { NextResponse } from 'next/server'
import { z } from 'zod'
import { ApiError, withAuth } from '@/lib/api-handler'
import { getEdgeCache } from '@/lib/edge-cache'
import { logger } from '@/lib/logger'
import {
  buildOpenMeteoForecastUrl,
  filterWeatherDays,
  parseOpenMeteoDaily,
  roundWeatherCoord,
  type WeatherDay,
} from '@/lib/weather'

/** Vorhersage ändert sich mehrmals täglich – 3 h im Edge-Cache reichen. */
const CACHE_SECONDS = 3 * 60 * 60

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
    throw new ApiError(502, 'Wetterdienst nicht erreichbar')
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

/**
 * GET /api/weather?lat=&lng=&start=&end=
 * Tagesvorhersage (Open-Meteo) für einen Campingplatz im Reisezeitraum (#258).
 * Antworten werden pro Koordinate im Edge-Cache gehalten (Free-Tier, keine D1-Abfrage).
 */
export const GET = withAuth(
  async ({ query }) => {
    let days: WeatherDay[]
    try {
      days = await loadForecastDays(query.lat, query.lng)
    } catch (error) {
      if (error instanceof ApiError) throw error
      logger.warn('Open-Meteo nicht erreichbar', error)
      throw new ApiError(502, 'Wetterdienst nicht erreichbar')
    }
    const data = filterWeatherDays(days, query.start, query.end)
    const out = NextResponse.json({ success: true, data })
    out.headers.set('Cache-Control', 'private, max-age=1800')
    return out
  },
  { route: 'GET /api/weather', query: weatherQuery }
)
