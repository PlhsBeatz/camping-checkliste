import { describe, expect, it } from 'vitest'
import {
  climatePackingHints,
  climateWindows,
  computeClimate,
  tripDayCount,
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

  it('bildet Vergleichsfenster der Vorjahre (Jahreswechsel, Schalttag)', () => {
    expect(tripDayCount('2027-07-09', '2027-07-23')).toBe(15)
    expect(climateWindows('2027-07-09', '2027-07-23', 2026, 2)).toEqual([
      { start: '2024-07-09', end: '2024-07-23' },
      { start: '2025-07-09', end: '2025-07-23' },
    ])
    expect(climateWindows('2026-12-30', '2027-01-02', 2026, 1)).toEqual([
      { start: '2025-12-30', end: '2026-01-02' },
    ])
    expect(climateWindows('2028-02-29', '2028-03-01', 2026, 1)[0]!.start).toBe('2025-02-28')
  })

  it('mittelt nur Tage innerhalb der Fenster', () => {
    const climate = computeClimate(
      {
        daily: {
          time: ['2024-07-09', '2024-07-10', '2024-07-11', '2025-07-09', '2025-07-10'],
          temperature_2m_max: [20, 30, 99, 22, 28],
          temperature_2m_min: [10, 12, 99, 8, 10],
          precipitation_sum: [0, 5, 99, 2, 0],
          sunshine_duration: [36000, 7200, 0, 28800, 36000],
        },
      },
      [
        { start: '2024-07-09', end: '2024-07-10' },
        { start: '2025-07-09', end: '2025-07-10' },
      ],
      2
    )
    expect(climate).toMatchObject({
      fromYear: 2024,
      toYear: 2025,
      sampleDays: 4,
      tripDays: 2,
      avgTempMax: 25,
      avgTempMin: 10,
      rainDayShare: 0.5,
      avgSunshineHours: 7.5,
      extremeMax: 30,
      extremeMin: 8,
    })
    expect(computeClimate({ daily: { time: [] } }, [], 1)).toBeNull()
  })

  it('leitet Packhinweise aus dem Klimamittel ab', () => {
    const base = {
      fromYear: 2021, toYear: 2025, sampleDays: 70, tripDays: 14,
      avgTempMax: 22, avgTempMin: 12, avgPrecipitationMm: 1, rainDayShare: 0.1,
      avgSunshineHours: 8, extremeMax: 27, extremeMin: 7,
    }
    expect(climatePackingHints(base)).toEqual([])
    expect(climatePackingHints({ ...base, rainDayShare: 0.4, extremeMin: -1 })).toEqual([
      'Oft Regen um diese Zeit – Regenkleidung?',
      'Kalte Nächte möglich – warme Schlafsachen',
    ])
  })
})
