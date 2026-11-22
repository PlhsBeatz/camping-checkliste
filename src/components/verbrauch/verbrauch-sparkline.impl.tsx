'use client'

/**
 * Sparkline der Verbrauchs-Übersicht. Eigenes Modul, damit Recharts (~370 kB inkl. lodash)
 * nur nachgeladen wird – siehe `verbrauch-uebersicht-karten.tsx` (#261).
 */
import { useMemo } from 'react'
import { Area, AreaChart, ResponsiveContainer, YAxis } from 'recharts'
import type { VerbrauchUebersichtStats } from '@/lib/verbrauch-uebersicht'
import { BRAND_GREEN_RGB } from '@/lib/brand-colors'

export function Sparkline({
  punkte,
  gradientId,
}: {
  punkte: VerbrauchUebersichtStats['punkte']
  gradientId: string
}) {
  const data = useMemo(
    () => punkte.map((p) => ({ v: p.proTag, datum: p.datum })),
    [punkte]
  )

  if (data.length < 2) {
    return null
  }

  return (
    <ResponsiveContainer width="100%" height="100%">
      <AreaChart data={data} margin={{ top: 8, right: 0, left: 0, bottom: 0 }}>
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={BRAND_GREEN_RGB} stopOpacity={0.35} />
            <stop offset="100%" stopColor={BRAND_GREEN_RGB} stopOpacity={0.02} />
          </linearGradient>
        </defs>
        <YAxis hide domain={['dataMin', 'dataMax']} />
        <Area
          type="monotone"
          dataKey="v"
          stroke={BRAND_GREEN_RGB}
          strokeWidth={1.5}
          strokeOpacity={0.45}
          fill={`url(#${gradientId})`}
          isAnimationActive={false}
          dot={false}
          activeDot={false}
        />
      </AreaChart>
    </ResponsiveContainer>
  )
}
