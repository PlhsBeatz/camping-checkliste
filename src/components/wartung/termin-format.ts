'use client'

import { useCallback } from 'react'
import { useTranslations } from 'next-intl'
import { normalizeCalendarDate, todayInAppTimezone } from '@/lib/app-timezone'
import type { Faelligkeit } from '@/lib/db/wartung'
import { formatDate } from '@/lib/i18n/format'

/** Am PC scrollt der Dialog selbst, in der mobilen Schublade übernimmt das `ResponsiveModal` */
export const WARTUNG_DIALOG = 'sm:max-h-[90dvh] sm:overflow-y-auto'

function alsDatum(ymd: string): Date {
  const [y, m, d] = normalizeCalendarDate(ymd).split('-').map(Number)
  return new Date(y ?? 1970, (m ?? 1) - 1, d ?? 1)
}

/** „Freitag, 31. Juli“, in anderen Jahren mit Jahreszahl */
export function tagMitWochentag(ymd: string): string {
  const jahr = normalizeCalendarDate(ymd).slice(0, 4) !== todayInAppTimezone().slice(0, 4)
  return formatDate(alsDatum(ymd), {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    ...(jahr ? { year: 'numeric' } : {}),
  })
}

/** „31. Juli 2027“ */
export function tagMonatJahr(ymd: string): string {
  return formatDate(alsDatum(ymd), { day: 'numeric', month: 'long', year: 'numeric' })
}

/** „Juli 2027“ */
export function monatJahr(ymd: string): string {
  return formatDate(alsDatum(ymd), { month: 'long', year: 'numeric' })
}

/** „März“ zu 1–12 */
export function monatsName(monat: number): string {
  return formatDate(new Date(2024, monat - 1, 1), { month: 'long' })
}

/** Tage vor dem Termin in Alltagseinheiten: „2 Wochen“, „1 Monat“, sonst Tage */
export function useDauer(): (tage: number) => string {
  const t = useTranslations('wartung.dauer')
  return useCallback(
    (tage) => {
      if (tage > 0 && tage % 30 === 0) return t('monat', { count: tage / 30 })
      if (tage > 0 && tage < 30 && tage % 7 === 0) return t('woche', { count: tage / 7 })
      return t('tage', { count: tage })
    },
    [t]
  )
}

/** Fahrzeug oder Gegenstand, zu dem der Termin gehört */
export function gehoertZu(termin: Faelligkeit): string | null {
  return termin.transport_name ?? termin.equipment_was ?? null
}
