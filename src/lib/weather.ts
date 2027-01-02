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

/** Textschlüssel unter `reiseplan.wetter.lage` */
export type WeatherText =
  | 'sonnig'
  | 'ueberwiegendSonnig'
  | 'teilweiseBewoelkt'
  | 'bewoelkt'
  | 'nebel'
  | 'nieselregen'
  | 'regenschauer'
  | 'regen'
  | 'schnee'
  | 'gewitter'
  | 'wechselhaft'

/** Textschlüssel unter `reiseplan.wetter.packhinweis` */
export type WeatherHint =
  | 'regen'
  | 'gewitter'
  | 'heiss'
  | 'kalteNaechte'
  | 'starkeBoeen'
  | 'oftRegen'
  | 'heissMoeglich'
  | 'kalteNaechteMoeglich'

/** WMO-Code → grobe Kategorie (für Icon) und Textschlüssel. */
export function describeWeatherCode(code: number): { kind: WeatherKind; text: WeatherText } {
  if (code === 0) return { kind: 'clear', text: 'sonnig' }
  if (code === 1) return { kind: 'partly', text: 'ueberwiegendSonnig' }
  if (code === 2) return { kind: 'partly', text: 'teilweiseBewoelkt' }
  if (code === 3) return { kind: 'cloudy', text: 'bewoelkt' }
  if (code === 45 || code === 48) return { kind: 'fog', text: 'nebel' }
  if (code >= 51 && code <= 57) return { kind: 'drizzle', text: 'nieselregen' }
  if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) {
    return { kind: 'rain', text: code >= 80 ? 'regenschauer' : 'regen' }
  }
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) {
    return { kind: 'snow', text: 'schnee' }
  }
  if (code >= 95) return { kind: 'thunder', text: 'gewitter' }
  return { kind: 'cloudy', text: 'wechselhaft' }
}

/**
 * Kurze Packhinweise aus der Vorhersage (z. B. Regen erwartet), als Textschlüssel.
 * Bewusst wenige, deutliche Schwellen.
 */
export function weatherPackingHints(days: WeatherDay[]): WeatherHint[] {
  if (days.length === 0) return []
  const hints: WeatherHint[] = []
  const rainy = days.filter(
    (d) =>
      (d.precipitationMm ?? 0) >= 2 ||
      (d.precipitationProbability ?? 0) >= 60 ||
      ['rain', 'drizzle', 'thunder'].includes(describeWeatherCode(d.code).kind)
  )
  if (rainy.length > 0) hints.push('regen')
  if (days.some((d) => describeWeatherCode(d.code).kind === 'thunder')) {
    hints.push('gewitter')
  }
  const maxTemp = Math.max(...days.map((d) => d.tempMax ?? -Infinity))
  const minTemp = Math.min(...days.map((d) => d.tempMin ?? Infinity))
  if (maxTemp >= 28) hints.push('heiss')
  if (minTemp <= 5) hints.push('kalteNaechte')
  if (days.some((d) => (d.windGustsKmh ?? 0) >= 60)) {
    hints.push('starkeBoeen')
  }
  return hints
}

// ---------------------------------------------------------------------------
// Klimamittel für Reisen außerhalb des Vorhersagehorizonts (#258)
// ---------------------------------------------------------------------------

/** Anzahl zurückliegender, abgeschlossener Jahre für das Klimamittel. */
export const CLIMATE_YEARS = 10

/** Ab dieser Tagesmenge zählt ein Tag als Regentag. */
const RAIN_DAY_MM = 1

export interface WeatherClimate {
  /** Erstes und letztes ausgewertetes Jahr */
  fromYear: number
  toYear: number
  /** Anzahl ausgewerteter Tage (über alle Jahre) */
  sampleDays: number
  /** Reisetage im Zeitraum */
  tripDays: number
  avgTempMax: number | null
  avgTempMin: number | null
  /** Ø Niederschlag pro Tag (mm) */
  avgPrecipitationMm: number | null
  /** Anteil Regentage 0–1 */
  rainDayShare: number | null
  /** Ø Sonnenstunden pro Tag */
  avgSunshineHours: number | null
  /** Höchstes Tagesmaximum / tiefstes Minimum in den Vergleichsjahren */
  extremeMax: number | null
  extremeMin: number | null
}

export type WeatherResult =
  | ({ kind: 'forecast' } & WeatherForecastResult)
  | { kind: 'climate'; climate: WeatherClimate | null }

function parseYmd(s: string): Date {
  const [y, m, d] = s.split('-').map(Number)
  return new Date(Date.UTC(y!, (m ?? 1) - 1, d ?? 1))
}

function toYmd(d: Date): string {
  return d.toISOString().slice(0, 10)
}

/** Tage zwischen zwei Daten (inklusive). */
export function tripDayCount(start: string, end: string): number {
  return Math.round((parseYmd(end).getTime() - parseYmd(start).getTime()) / 86_400_000) + 1
}

/**
 * Gleicher Kalenderzeitraum in früheren Jahren. Übers Jahresende reichende Reisen
 * bleiben zusammenhängend; 29.2. wird in Nicht-Schaltjahren zum 28.2.
 */
export function climateWindows(
  start: string,
  end: string,
  currentYear: number,
  years = CLIMATE_YEARS
): { start: string; end: string }[] {
  const [, sm, sd] = start.split('-').map(Number)
  const length = Math.max(1, Math.min(tripDayCount(start, end), 60))
  const out: { start: string; end: string }[] = []
  for (let y = currentYear - years; y < currentYear; y++) {
    const isLeap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0
    const day = sm === 2 && sd === 29 && !isLeap ? 28 : sd!
    const s = new Date(Date.UTC(y, sm! - 1, day))
    const e = new Date(s)
    e.setUTCDate(e.getUTCDate() + length - 1)
    out.push({ start: toYmd(s), end: toYmd(e) })
  }
  return out
}

/** Ein Archivabruf für alle Vergleichsjahre (erstes bis letztes Fenster, wird danach gefiltert). */
export function buildOpenMeteoArchiveUrl(lat: number, lng: number, start: string, end: string): string {
  const params = new URLSearchParams({
    latitude: String(roundWeatherCoord(lat)),
    longitude: String(roundWeatherCoord(lng)),
    start_date: start,
    end_date: end,
    daily: 'temperature_2m_max,temperature_2m_min,precipitation_sum,sunshine_duration',
    timezone: 'auto',
  })
  return `https://archive-api.open-meteo.com/v1/archive?${params.toString()}`
}

type ArchiveDaily = {
  time?: unknown
  temperature_2m_max?: unknown
  temperature_2m_min?: unknown
  precipitation_sum?: unknown
  sunshine_duration?: unknown
}

const round1 = (n: number) => Math.round(n * 10) / 10
const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null)

/** Archivantwort auf die Fenster begrenzen und mitteln. */
export function computeClimate(
  json: unknown,
  windows: { start: string; end: string }[],
  tripDays: number
): WeatherClimate | null {
  const daily = (json as { daily?: ArchiveDaily } | null)?.daily
  if (!daily || !Array.isArray(daily.time) || windows.length === 0) return null
  const inWindow = (d: string) => windows.some((w) => d >= w.start && d <= w.end)
  const tMax: number[] = []
  const tMin: number[] = []
  const precip: number[] = []
  const sun: number[] = []
  daily.time.forEach((t, i) => {
    if (typeof t !== 'string' || !inWindow(t)) return
    const mx = numAt(daily.temperature_2m_max, i)
    const mn = numAt(daily.temperature_2m_min, i)
    const p = numAt(daily.precipitation_sum, i)
    const s = numAt(daily.sunshine_duration, i)
    if (mx != null) tMax.push(mx)
    if (mn != null) tMin.push(mn)
    if (p != null) precip.push(p)
    if (s != null) sun.push(s / 3600)
  })
  const sampleDays = Math.max(tMax.length, tMin.length, precip.length)
  if (sampleDays === 0) return null
  const a = (xs: number[]) => {
    const v = avg(xs)
    return v == null ? null : round1(v)
  }
  return {
    fromYear: Number(windows[0]!.start.slice(0, 4)),
    toYear: Number(windows[windows.length - 1]!.start.slice(0, 4)),
    sampleDays,
    tripDays,
    avgTempMax: a(tMax),
    avgTempMin: a(tMin),
    avgPrecipitationMm: a(precip),
    rainDayShare: precip.length
      ? round1((precip.filter((p) => p >= RAIN_DAY_MM).length / precip.length) * 100) / 100
      : null,
    avgSunshineHours: a(sun),
    extremeMax: tMax.length ? round1(Math.max(...tMax)) : null,
    extremeMin: tMin.length ? round1(Math.min(...tMin)) : null,
  }
}

/** Packhinweise aus dem Klimamittel – gleiche Schwellen wie bei der Vorhersage. */
export function climatePackingHints(c: WeatherClimate): WeatherHint[] {
  const hints: WeatherHint[] = []
  if ((c.rainDayShare ?? 0) >= 0.3) hints.push('oftRegen')
  if ((c.avgTempMax ?? 0) >= 28 || (c.extremeMax ?? 0) >= 32) {
    hints.push('heissMoeglich')
  }
  if ((c.avgTempMin ?? 99) <= 5 || (c.extremeMin ?? 99) <= 0) {
    hints.push('kalteNaechteMoeglich')
  }
  return hints
}
