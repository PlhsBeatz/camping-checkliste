'use client'

import { useEffect, useState, useCallback } from 'react'
import * as SunCalc from 'suncalc'
import { format } from 'date-fns'
import { useTranslations } from 'next-intl'
import { BRAND_GREEN_RGB, BRAND_ORANGE_RGB } from '@/lib/brand-colors'
import { dateFnsLocale } from '@/lib/i18n/format'

/** SunCalc-Azimut: 0 = Süd, positiv westwärts → Kompassgrad (0 = Nord). */
function suncalcAzimuthToCompass(azimuthRad: number): number {
  const deg = (azimuthRad * 180) / Math.PI
  return (((deg + 180) % 360) + 360) % 360
}

function sameCalendarDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  )
}

interface SunData {
  sunrise: Date
  sunset: Date
  solarNoon: Date
  sunriseAzimuth: number
  sunsetAzimuth: number
  solarNoonAzimuth: number
  currentAzimuth: number
  currentAltitude: number
  isPolarDay: boolean
  isPolarNight: boolean
}

function computeSunData(
  lat: number,
  lng: number,
  /** Kalendertag (Mitte des Tages) für Auf-/Untergang/Mittag */
  day: Date,
  /** Echte Uhrzeit für „Sonne jetzt“; null = kein Live-Stand (anderer Tag) */
  liveNow: Date | null
): SunData | null {
  try {
    const times = SunCalc.getTimes(day, lat, lng)
    const sunrise = times.sunrise
    const sunset = times.sunset
    const solarNoon = times.solarNoon

    if (!sunrise || !sunset) {
      return {
        sunrise: new Date(),
        sunset: new Date(),
        solarNoon: solarNoon ?? new Date(),
        sunriseAzimuth: 0,
        sunsetAzimuth: 0,
        solarNoonAzimuth: 180,
        currentAzimuth: 0,
        currentAltitude: -1,
        isPolarDay: true,
        isPolarNight: false,
      }
    }

    const sunrisePos = SunCalc.getPosition(sunrise, lat, lng)
    const sunsetPos = SunCalc.getPosition(sunset, lat, lng)
    const solarNoonPos = SunCalc.getPosition(solarNoon ?? day, lat, lng)
    const currentPos = liveNow
      ? SunCalc.getPosition(liveNow, lat, lng)
      : solarNoonPos

    const sunriseAzimuth = suncalcAzimuthToCompass(sunrisePos.azimuth)
    const sunsetAzimuth = suncalcAzimuthToCompass(sunsetPos.azimuth)
    const solarNoonAzimuth = suncalcAzimuthToCompass(solarNoonPos.azimuth)
    const currentAzimuth = suncalcAzimuthToCompass(currentPos.azimuth)

    const isPolarDay =
      sunrise.getTime() === sunset.getTime() && currentPos.altitude > 0
    const isPolarNight =
      sunrise.getTime() === sunset.getTime() && currentPos.altitude <= 0

    return {
      sunrise,
      sunset,
      solarNoon: solarNoon ?? day,
      sunriseAzimuth,
      sunsetAzimuth,
      solarNoonAzimuth,
      currentAzimuth,
      currentAltitude: liveNow ? currentPos.altitude : -1,
      isPolarDay,
      isPolarNight,
    }
  } catch {
    return null
  }
}

/** Convert compass degrees (0=North, 90=East) to SVG coordinates (center cx,cy, radius r). SVG: 0° = East (right). */
function compassToSvg(compassDeg: number, cx: number, cy: number, r: number) {
  const rad = ((90 - compassDeg) * Math.PI) / 180
  return {
    x: cx + r * Math.cos(rad),
    y: cy - r * Math.sin(rad),
  }
}

/** Prüft ob Winkel im Sonnenbogen (gelber Bereich) liegt */
function isInSunArc(
  deg: number,
  sunStart: number,
  sunEnd: number,
  isPolarDay: boolean,
  isPolarNight: boolean
): boolean {
  if (isPolarDay) return true
  if (isPolarNight) return false
  const d = (deg + 360) % 360
  const s = (sunStart + 360) % 360
  const e = (sunEnd + 360) % 360
  if (s <= e) return d >= s && d <= e
  return d >= s || d <= e
}

interface SonnenAusrichtungCompassProps {
  lat: number
  lng: number
  date?: Date
  deviceHeading: number | null
}

export function SonnenAusrichtungCompass({
  lat,
  lng,
  date,
  deviceHeading,
}: SonnenAusrichtungCompassProps) {
  const t = useTranslations('sonnen.compassView')
  const [sunData, setSunData] = useState<SunData | null>(null)

  const updateSunData = useCallback(() => {
    const now = new Date()
    const day = date ? new Date(date) : new Date(now)
    day.setHours(12, 0, 0, 0)
    // Live-Sonnenstand nur Vor Ort oder wenn Planungsdatum = heute
    const liveNow = !date || sameCalendarDay(day, now) ? now : null
    setSunData(computeSunData(lat, lng, day, liveNow))
  }, [lat, lng, date])

  useEffect(() => {
    updateSunData()
    const day = date ? new Date(date) : new Date()
    if (date) day.setHours(12, 0, 0, 0)
    const live = !date || sameCalendarDay(day, new Date())
    if (!live) return
    const interval = setInterval(updateSunData, 30000)
    return () => clearInterval(interval)
  }, [updateSunData, date])

  if (!sunData) return null

  const size = 360
  const cx = size / 2
  const cy = size / 2
  const r = size / 2 - 8

  const rotation = deviceHeading != null ? -deviceHeading : 0

  let sunArcStart = sunData.sunriseAzimuth
  let sunArcEnd = sunData.sunsetAzimuth

  if (sunData.isPolarDay) {
    sunArcStart = 0
    sunArcEnd = 360
  } else if (sunData.isPolarNight) {
    sunArcStart = 0
    sunArcEnd = 0
  } else if (sunArcStart > sunArcEnd) {
    sunArcEnd += 360
  }

  const sunStart = compassToSvg(sunArcStart % 360, cx, cy, r)
  const sunEnd = compassToSvg(sunArcEnd % 360, cx, cy, r)
  const sunPos = compassToSvg(sunData.currentAzimuth, cx, cy, r * 0.85)

  const largeArc = sunData.isPolarDay || (sunArcEnd - sunArcStart) > 180 ? 1 : 0

  const sunArcPath =
    sunData.isPolarNight
      ? ''
      : sunData.isPolarDay
        ? `M ${cx + r} ${cy} A ${r} ${r} 0 0 1 ${cx + r} ${cy}`
        : `M ${sunStart.x} ${sunStart.y} A ${r} ${r} 0 ${largeArc} 1 ${sunEnd.x} ${sunEnd.y}`

  return (
    <div className="flex flex-col items-center gap-6">
      <div className="p-4">
        {/* Schatten auf äußerem Container: rotiert nicht mit der Kompassfläche */}
        <div
          className="relative rounded-full w-full max-w-[min(calc(100vw-2rem),360px)] aspect-square"
          style={{
            boxShadow: '0 25px 50px -12px rgb(0 0 0 / 0.45), 0 12px 24px -8px rgb(0 0 0 / 0.3)',
          }}
        >
          <div
            className="relative rounded-full overflow-hidden w-full h-full will-change-transform"
            style={{ transform: `rotate(${rotation}deg)` }}
          >
        <svg
          width={size}
          height={size}
          viewBox={`0 0 ${size} ${size}`}
          className="w-full h-full block"
        >
          <defs>
            <linearGradient id="sunArcGradient" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#fde68a" />
              <stop offset="100%" stopColor="#fcd34d" />
            </linearGradient>
            {!sunData.isPolarDay && !sunData.isPolarNight && (() => {
              const labelR = r - 22
              const sr = sunData.sunriseAzimuth
              const sn = sunData.solarNoonAzimuth
              const ss = sunData.sunsetAzimuth
              return (
                <>
                  {/* Sonnenaufgang: Bogen dichter am grünen Rand, Icon am Anfang (zur grünen Fläche) */}
                  <path
                    id="time-path-sunrise"
                    d={`M ${compassToSvg(sr + 4, cx, cy, labelR).x} ${compassToSvg(sr + 4, cx, cy, labelR).y} A ${labelR} ${labelR} 0 0 1 ${compassToSvg(sr + 24, cx, cy, labelR).x} ${compassToSvg(sr + 24, cx, cy, labelR).y}`}
                    fill="none"
                  />
                  {/* Mittagssonne: zentriert im Gelben */}
                  <path
                    id="time-path-noon"
                    d={`M ${compassToSvg(sn - 10, cx, cy, labelR).x} ${compassToSvg(sn - 10, cx, cy, labelR).y} A ${labelR} ${labelR} 0 0 1 ${compassToSvg(sn + 10, cx, cy, labelR).x} ${compassToSvg(sn + 10, cx, cy, labelR).y}`}
                    fill="none"
                  />
                  {/* Sonnenuntergang: Bogen dichter am grünen Rand, Icon am Ende (zur grünen Fläche) */}
                  <path
                    id="time-path-sunset"
                    d={`M ${compassToSvg(ss - 24, cx, cy, labelR).x} ${compassToSvg(ss - 24, cx, cy, labelR).y} A ${labelR} ${labelR} 0 0 1 ${compassToSvg(ss - 4, cx, cy, labelR).x} ${compassToSvg(ss - 4, cx, cy, labelR).y}`}
                    fill="none"
                  />
                </>
              )
            })()}
          </defs>

          {/* Vollflächiger Hintergrund – kein Rand */}
          <rect width={size} height={size} fill={BRAND_GREEN_RGB} />

          {/* Dark green compass circle (night) */}
          <circle cx={cx} cy={cy} r={r} fill={BRAND_GREEN_RGB} />

          {/* Yellow sun arc (daylight) - Packstatus fest installiert amber-200 */}
          {sunArcPath && (
            <path
              d={`${sunArcPath} L ${cx} ${cy} Z`}
              fill="url(#sunArcGradient)"
            />
          )}

          {/* Degree markings: alle 15° deutlicher (1 Stunde), alle 1° fein – gleiche Farben */}
          {Array.from({ length: 360 }, (_, i) => {
            const isMajor = i % 15 === 0
            const inSun = isInSunArc(i, sunArcStart, sunArcEnd, sunData.isPolarDay, sunData.isPolarNight)
            const outer = compassToSvg(i, cx, cy, r)
            const tickLen = isMajor ? 8 : 3
            const inner = compassToSvg(i, cx, cy, r - tickLen)
            return (
              <line
                key={i}
                x1={outer.x}
                y1={outer.y}
                x2={inner.x}
                y2={inner.y}
                stroke={inSun ? BRAND_GREEN_RGB : 'white'}
                strokeWidth={isMajor ? 1.5 : 0.6}
                strokeLinecap="round"
                opacity={isMajor ? (inSun ? 0.9 : 0.85) : (inSun ? 0.5 : 0.45)}
              />
            )
          })}

          {/* Sun symbol at current position (only if above horizon) - accent orange, schlicht */}
          {sunData.currentAltitude > -0.1 && (
            <g transform={`translate(${sunPos.x}, ${sunPos.y})`}>
              <circle r={8} fill={BRAND_ORANGE_RGB} />
              {[0, 90, 180, 270].map((deg) => {
                const rad = (deg * Math.PI) / 180
                return (
                  <line
                    key={deg}
                    x1={4 * Math.cos(rad)}
                    y1={-4 * Math.sin(rad)}
                    x2={8 * Math.cos(rad)}
                    y2={-8 * Math.sin(rad)}
                    stroke={BRAND_ORANGE_RGB}
                    strokeWidth={1.5}
                    strokeLinecap="round"
                  />
                )
              })}
            </g>
          )}

          {/* N with arrow at top - white */}
          <g transform={`translate(${cx}, ${cy - r + 40})`}>
            <polygon points="0,-18 5,-2 -5,-2" fill="white" stroke="white" strokeWidth={0.5} />
            <text
              x="0"
              y="16"
              textAnchor="middle"
              dominantBaseline="middle"
              className="text-lg font-bold fill-white"
              style={{ fontFamily: 'var(--font-geist-sans), sans-serif' }}
            >
              {t('north')}
            </text>
          </g>

          {/* Uhrzeiten am Kreis: Sonnenaufgang (Icon vor Uhrzeit), Mittagssonne, Sonnenuntergang (Icon hinter Uhrzeit) */}
          {!sunData.isPolarDay && !sunData.isPolarNight && (() => {
            const labelR = r - 22
            const sr = sunData.sunriseAzimuth
            const ss = sunData.sunsetAzimuth
            const sunriseIconPos = compassToSvg(sr + 4, cx, cy, labelR)
            const sunsetIconPos = compassToSvg(ss - 4, cx, cy, labelR)
            return (
              <>
                {/* Sonnenaufgang-Icon: Halbkreis + Horizont + Pfeil, mittig zum Text */}
                <g transform={`translate(${sunriseIconPos.x}, ${sunriseIconPos.y}) rotate(${-(sr + 4)}) translate(0, 1)`}>
                  <path d="M 2.5 0 A 2.5 2.5 0 0 0 -2.5 0" fill={BRAND_GREEN_RGB} />
                  <path d="M-3.5 0 L3.5 0" stroke={BRAND_GREEN_RGB} strokeWidth={1.2} strokeLinecap="round" />
                  <polygon points="0,-1.2 0.35,0.2 -0.35,0.2" fill={BRAND_GREEN_RGB} />
                </g>
                <text
                  fontSize="11"
                  fill={BRAND_GREEN_RGB}
                  fontWeight="600"
                  style={{ fontFamily: 'var(--font-geist-sans), sans-serif' }}
                >
                  <textPath href="#time-path-sunrise" startOffset="18%" textAnchor="start">
                    {format(sunData.sunrise, 'HH:mm', { locale: dateFnsLocale() })}
                  </textPath>
                </text>
                <text
                  fontSize="11"
                  fill={BRAND_GREEN_RGB}
                  fontWeight="600"
                  style={{ fontFamily: 'var(--font-geist-sans), sans-serif' }}
                >
                  <textPath href="#time-path-noon" startOffset="50%" textAnchor="middle">
                    {format(sunData.solarNoon, 'HH:mm', { locale: dateFnsLocale() })}
                  </textPath>
                </text>
                <text
                  fontSize="11"
                  fill={BRAND_GREEN_RGB}
                  fontWeight="600"
                  style={{ fontFamily: 'var(--font-geist-sans), sans-serif' }}
                >
                  <textPath href="#time-path-sunset" startOffset="82%" textAnchor="end">
                    {format(sunData.sunset, 'HH:mm', { locale: dateFnsLocale() })}
                  </textPath>
                </text>
                {/* Sonnenuntergang-Icon: Halbkreis + Horizont + Pfeil, mittig zum Text */}
                <g transform={`translate(${sunsetIconPos.x}, ${sunsetIconPos.y}) rotate(${-(ss - 4) + 180}) translate(0, -1)`}>
                  <path d="M -2.5 0 A 2.5 2.5 0 0 1 2.5 0" fill={BRAND_GREEN_RGB} />
                  <path d="M-3.5 0 L3.5 0" stroke={BRAND_GREEN_RGB} strokeWidth={1.2} strokeLinecap="round" />
                  <polygon points="0,1.2 0.35,-0.2 -0.35,-0.2" fill={BRAND_GREEN_RGB} />
                </g>
              </>
            )
          })()}
        </svg>
          </div>
        </div>
      </div>

      {/* Data panel */}
      <div className="w-full max-w-xs rounded-lg bg-card border border-border p-4 space-y-2">
        <div className="flex justify-between text-sm">
          <span className="text-muted-foreground">{t('sunrise')}</span>
          <span className="font-medium text-foreground">
            {sunData.isPolarDay ? '—' : sunData.isPolarNight ? '—' : format(sunData.sunrise, 'HH:mm', { locale: dateFnsLocale() })}
          </span>
        </div>
        <div className="flex justify-between text-sm">
          <span className="text-muted-foreground">{t('noon')}</span>
          <span className="font-medium text-foreground">{format(sunData.solarNoon, 'HH:mm', { locale: dateFnsLocale() })}</span>
        </div>
        <div className="flex justify-between text-sm">
          <span className="text-muted-foreground">{t('sunset')}</span>
          <span className="font-medium text-foreground">
            {sunData.isPolarDay ? '—' : sunData.isPolarNight ? '—' : format(sunData.sunset, 'HH:mm', { locale: dateFnsLocale() })}
          </span>
        </div>
      </div>

      {(sunData.isPolarDay || sunData.isPolarNight) && (
        <p className="text-sm text-muted-foreground">
          {sunData.isPolarDay ? t('polarDay') : t('polarNight')}
        </p>
      )}
    </div>
  )
}
