/**
 * Wettervorhersage über Open-Meteo (kostenlos, ohne Key) – reine Hilfsfunktionen (#258).
 *
 * Die API-Route lädt die Vorhersage für die Koordinaten (gerundet, damit der Edge-Cache greift)
 * und filtert auf den Reisezeitraum. Außerhalb des Vorhersagehorizonts wird nichts angezeigt –
 * nur ein Hinweis, ab wann eine Vorhersage verfügbar ist.
 */

/** Open-Meteo liefert bis zu 16 Tage Vorhersage. */
export const WEATHER_FORECAST_DAYS = 16

/** Ein Vorhersagetag am Campingplatz. */
export interface WeatherDay {
  /** YYYY-MM-DD (Ortszeit des Platzes) */
  date: string
  /** WMO-Wettercode */
  code: number
  tempMax: number | null
  tempMin: number | null
  /** Niederschlagssumme in mm */
  precipitationMm: number | null
  /** Max. Regenwahrscheinlichkeit in % */
  precipitationProbability: number | null
  /** Max. Windböen in km/h */
  windGustsKmh: number | null
}

export interface WeatherForecastResult {
  /** Tage im Reisezeitraum, für die eine Vorhersage existiert */
  days: WeatherDay[]
  /** Letzter Tag mit Vorhersage (YYYY-MM-DD) */
  forecastUntil: string | null
}

/** Koordinaten auf ~1 km runden – gemeinsamer Cache-Eintrag für nahe Abfragen. */
export function roundWeatherCoord(value: number): number {
  return Math.round(value * 100) / 100
}

export function buildOpenMeteoForecastUrl(lat: number, lng: number): string {
  const params = new URLSearchParams({
    latitude: String(roundWeatherCoord(lat)),
    longitude: String(roundWeatherCoord(lng)),
    daily: [
      'weather_code',
      'temperature_2m_max',
      'temperature_2m_min',
      'precipitation_sum',
      'precipitation_probability_max',
      'wind_gusts_10m_max',
    ].join(','),
    timezone: 'auto',
    forecast_days: String(WEATHER_FORECAST_DAYS),
  })
  return `https://api.open-meteo.com/v1/forecast?${params.toString()}`
}

type OpenMeteoDaily = {
  time?: unknown
  weather_code?: unknown
  temperature_2m_max?: unknown
  temperature_2m_min?: unknown
  precipitation_sum?: unknown
  precipitation_probability_max?: unknown
  wind_gusts_10m_max?: unknown
}

function numAt(arr: unknown, i: number): number | null {
  if (!Array.isArray(arr)) return null
  const v = arr[i]
  return typeof v === 'number' && Number.isFinite(v) ? v : null
}

/** Open-Meteo-Antwort (`daily`) in `WeatherDay[]` umwandeln; defensiv gegen fehlende Felder. */
export function parseOpenMeteoDaily(json: unknown): WeatherDay[] {
  const daily = (json as { daily?: OpenMeteoDaily } | null)?.daily
  if (!daily || !Array.isArray(daily.time)) return []
  const days: WeatherDay[] = []
  daily.time.forEach((t, i) => {
    if (typeof t !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(t)) return
    days.push({
      date: t,
      code: numAt(daily.weather_code, i) ?? 0,
      tempMax: numAt(daily.temperature_2m_max, i),
      tempMin: numAt(daily.temperature_2m_min, i),
      precipitationMm: numAt(daily.precipitation_sum, i),
      precipitationProbability: numAt(daily.precipitation_probability_max, i),
      windGustsKmh: numAt(daily.wind_gusts_10m_max, i),
    })
  })
  return days
}

/** Vorhersagetage auf den Reisezeitraum [start, end] (inklusive, YYYY-MM-DD) begrenzen. */
export function filterWeatherDays(
  days: WeatherDay[],
  start: string,
  end: string
): WeatherForecastResult {
  const forecastUntil = days.length > 0 ? days[days.length - 1]!.date : null
  return {
    days: days.filter((d) => d.date >= start && d.date <= end),
    forecastUntil,
  }
}

/** Datum (YYYY-MM-DD), ab dem für `start` eine Vorhersage verfügbar ist. */
export function forecastAvailableFrom(start: string): string {
  const [y, m, d] = start.split('-').map(Number)
  const date = new Date(Date.UTC(y!, (m ?? 1) - 1, d ?? 1))
  date.setUTCDate(date.getUTCDate() - (WEATHER_FORECAST_DAYS - 1))
  return date.toISOString().slice(0, 10)
}

export type WeatherKind =
  | 'clear'
  | 'partly'
  | 'cloudy'
  | 'fog'
  | 'drizzle'
  | 'rain'
  | 'snow'
  | 'thunder'

/** WMO-Code → grobe Kategorie (für Icon) und deutsches Label. */
export function describeWeatherCode(code: number): { kind: WeatherKind; label: string } {
  if (code === 0) return { kind: 'clear', label: 'Sonnig' }
  if (code === 1) return { kind: 'partly', label: 'Überwiegend sonnig' }
  if (code === 2) return { kind: 'partly', label: 'Teilweise bewölkt' }
  if (code === 3) return { kind: 'cloudy', label: 'Bewölkt' }
  if (code === 45 || code === 48) return { kind: 'fog', label: 'Nebel' }
  if (code >= 51 && code <= 57) return { kind: 'drizzle', label: 'Nieselregen' }
  if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) {
    return { kind: 'rain', label: code >= 80 ? 'Regenschauer' : 'Regen' }
  }
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) {
    return { kind: 'snow', label: 'Schnee' }
  }
  if (code >= 95) return { kind: 'thunder', label: 'Gewitter' }
  return { kind: 'cloudy', label: 'Wechselhaft' }
}

/**
 * Kurze Packhinweise aus der Vorhersage (z. B. „Regen erwartet – Regenkleidung?“).
 * Bewusst wenige, deutliche Schwellen.
 */
export function weatherPackingHints(days: WeatherDay[]): string[] {
  if (days.length === 0) return []
  const hints: string[] = []
  const rainy = days.filter(
    (d) =>
      (d.precipitationMm ?? 0) >= 2 ||
      (d.precipitationProbability ?? 0) >= 60 ||
      ['rain', 'drizzle', 'thunder'].includes(describeWeatherCode(d.code).kind)
  )
  if (rainy.length > 0) hints.push('Regen erwartet – Regenkleidung?')
  if (days.some((d) => describeWeatherCode(d.code).kind === 'thunder')) {
    hints.push('Gewitter möglich – Vorzelt/Markise sichern')
  }
  const maxTemp = Math.max(...days.map((d) => d.tempMax ?? -Infinity))
  const minTemp = Math.min(...days.map((d) => d.tempMin ?? Infinity))
  if (maxTemp >= 28) hints.push('Heiß – Sonnenschutz und genug Wasser')
  if (minTemp <= 5) hints.push('Kalte Nächte – warme Schlafsachen')
  if (days.some((d) => (d.windGustsKmh ?? 0) >= 60)) {
    hints.push('Starke Böen – Heringe und Abspannung prüfen')
  }
  return hints
}
