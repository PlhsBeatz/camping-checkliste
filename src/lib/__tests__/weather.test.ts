import { describe, expect, it } from 'vitest'
import {
  buildOpenMeteoForecastUrl,
  describeWeatherCode,
  filterWeatherDays,
  forecastAvailableFrom,
  parseOpenMeteoDaily,
  weatherPackingHints,
  type WeatherDay,
} from '@/lib/weather'

const day = (date: string, extra: Partial<WeatherDay> = {}): WeatherDay => ({
  date,
  code: 1,
  tempMax: 22,
  tempMin: 12,
  precipitationMm: 0,
  precipitationProbability: 0,
  windGustsKmh: 20,
  ...extra,
})

describe('weather', () => {
  it('rundet Koordinaten in der URL', () => {
    const url = buildOpenMeteoForecastUrl(47.123456, 11.987654)
    expect(url).toContain('latitude=47.12')
    expect(url).toContain('longitude=11.99')
    expect(url).toContain('forecast_days=16')
  })

  it('parst die daily-Antwort defensiv', () => {
    const days = parseOpenMeteoDaily({
      daily: {
        time: ['2026-07-01', 'kaputt', '2026-07-02'],
        weather_code: [61, 0, 3],
        temperature_2m_max: [20.5, 0, null],
        temperature_2m_min: [10, 0, 9],
      },
    })
    expect(days.map((d) => d.date)).toEqual(['2026-07-01', '2026-07-02'])
    expect(days[0]!.code).toBe(61)
    expect(days[1]!.tempMax).toBeNull()
    expect(days[1]!.precipitationMm).toBeNull()
    expect(parseOpenMeteoDaily(null)).toEqual([])
  })

  it('filtert auf den Reisezeitraum und meldet das Vorhersageende', () => {
    const res = filterWeatherDays(
      [day('2026-07-01'), day('2026-07-02'), day('2026-07-03')],
      '2026-07-02',
      '2026-07-10'
    )
    expect(res.days.map((d) => d.date)).toEqual(['2026-07-02', '2026-07-03'])
    expect(res.forecastUntil).toBe('2026-07-03')
  })

  it('berechnet, ab wann eine Vorhersage verfügbar ist', () => {
    expect(forecastAvailableFrom('2026-07-16')).toBe('2026-07-01')
    expect(forecastAvailableFrom('2026-03-05')).toBe('2026-02-18')
  })

  it('beschreibt WMO-Codes', () => {
    expect(describeWeatherCode(0).kind).toBe('clear')
    expect(describeWeatherCode(63).kind).toBe('rain')
    expect(describeWeatherCode(81).label).toBe('Regenschauer')
    expect(describeWeatherCode(95).kind).toBe('thunder')
    expect(describeWeatherCode(73).kind).toBe('snow')
  })

  it('leitet Packhinweise ab', () => {
    expect(weatherPackingHints([day('2026-07-01')])).toEqual([])
    const hints = weatherPackingHints([
      day('2026-07-01', { code: 95, tempMax: 31 }),
      day('2026-07-02', { tempMin: 3, windGustsKmh: 70 }),
    ])
    expect(hints).toContain('Regen erwartet – Regenkleidung?')
    expect(hints).toContain('Gewitter möglich – Vorzelt/Markise sichern')
    expect(hints).toContain('Heiß – Sonnenschutz und genug Wasser')
    expect(hints).toContain('Kalte Nächte – warme Schlafsachen')
    expect(hints).toContain('Starke Böen – Heringe und Abspannung prüfen')
  })
})
