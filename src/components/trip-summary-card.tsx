'use client'

import { useTranslations } from 'next-intl'
import { useMemo, useState } from 'react'
import { differenceInCalendarDays, format, parseISO } from 'date-fns'
import { ListChecks, Map as MapIcon } from 'lucide-react'
import { BrandIconWell } from '@/components/brand-icon-well'
import { ResponsiveModal } from '@/components/ui/responsive-modal'
import type { Mitreisender, Vacation } from '@/lib/db/types'
import { getVacationCountdown } from '@/lib/vacation-helpers'
import { groupAllMitreisendeByGruppe } from '@/lib/pack-profile-groups'
import { formatNights } from '@/lib/stay-format'
import { cn, getInitials } from '@/lib/utils'
import { getMitreisenderAvatarStyle } from '@/lib/user-colors'
import { dateFnsLocale, formatNumber } from '@/lib/i18n/format'

type Props = {
  vacation: Vacation
  /** YYYY-MM-DD – Neuberechnung über Mitternacht (PWA) */
  today: string
  placesCount: number
  /** Summe der bekannten Fahrtabschnitte; null = noch unbekannt */
  totalKm: number | null
  mitreisende: Mitreisender[]
  onOpenPackliste: () => void
  mapOpen: boolean
  onToggleMap: () => void
  /** Karte nur anbieten, wenn es etwas zu zeigen gibt */
  mapAvailable: boolean
}

const WELL_ICON = { upcoming: 'event', today: 'directions_car', active: 'directions_car', past: 'check_circle' } as const

/**
 * Kopf des Reiseplans: Countdown/Reisestand, Eckdaten, Mitreisende und die beiden Haupt-Aktionen
 * (Packliste, Karte).
 */
export function TripSummaryCard({
  vacation,
  today,
  placesCount,
  totalKm,
  mitreisende,
  onOpenPackliste,
  mapOpen,
  onToggleMap,
  mapAvailable,
}: Props) {
  const t = useTranslations('reiseplan.kopf')
  const [mitOpen, setMitOpen] = useState(false)
  const countdown = getVacationCountdown(vacation)
  const groups = useMemo(() => groupAllMitreisendeByGruppe(mitreisende), [mitreisende])
  const allNames = useMemo(() => mitreisende.map((m) => m.name), [mitreisende])

  const start = vacation.startdatum.slice(0, 10)
  const end = vacation.enddatum.slice(0, 10)
  const nights = Math.max(0, differenceInCalendarDays(parseISO(end), parseISO(start)))
  const totalDays = nights + 1
  const dayIndex = differenceInCalendarDays(parseISO(today), parseISO(start)) + 1
  const showProgress = countdown.tone === 'active' && dayIndex >= 1 && dayIndex <= totalDays
  const abfahrt = vacation.abfahrtdatum?.slice(0, 10)

  const facts = [formatNights(nights), `${placesCount} ${placesCount === 1 ? 'Platz' : 'Plätze'}`]
  if (totalKm != null && totalKm > 0) facts.push(`${formatNumber(Math.round(totalKm))} km`)
  if (abfahrt && abfahrt !== start && countdown.tone === 'upcoming') {
    facts.push(`Abfahrt ${format(parseISO(abfahrt), 'EEE, d. MMM', { locale: dateFnsLocale() })}`)
  }

  const headline =
    countdown.tone === 'upcoming' && countdown.secondary
      ? `${countdown.primary} ${countdown.secondary}`
      : countdown.secondary
        ? `${countdown.primary} · ${countdown.secondary}`
        : countdown.primary

  return (
    <div className="overflow-hidden rounded-xl border border-subtle bg-card shadow-sm" data-calendar-day={today}>
      <div className="flex items-center gap-3 px-4 py-3">
        <BrandIconWell icon={WELL_ICON[countdown.tone]} className="h-11 w-11" />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-brand-heading sm:text-base">{headline}</p>
          <p className="text-xs text-muted-foreground">
            {showProgress && `Tag ${dayIndex} von ${totalDays} · `}
            {facts.join(' · ')}
          </p>
        </div>
        {mitreisende.length > 0 && (
          <button
            type="button"
            onClick={() => setMitOpen(true)}
            className="flex shrink-0 items-center rounded-full p-1 hover:bg-muted"
            aria-label={`Mitreisende anzeigen (${mitreisende.length})`}
          >
            {mitreisende.slice(0, 5).map((m, i) => (
              <span
                key={m.id}
                className={cn(
                  'flex h-8 w-8 items-center justify-center rounded-full border-2 border-card text-[11px] font-bold',
                  i > 0 && '-ml-1.5'
                )}
                style={getMitreisenderAvatarStyle(m, i)}
                aria-hidden
              >
                {getInitials(m.name, allNames)}
              </span>
            ))}
            {mitreisende.length > 5 && (
              <span
                className="-ml-1.5 flex h-8 w-8 items-center justify-center rounded-full border-2 border-card bg-muted text-[11px] font-bold text-foreground"
                aria-hidden
              >
                +{mitreisende.length - 5}
              </span>
            )}
          </button>
        )}
      </div>

      {showProgress && (
        <div
          className="h-1 bg-muted"
          role="progressbar"
          aria-label="Reisefortschritt"
          aria-valuemin={1}
          aria-valuemax={totalDays}
          aria-valuenow={dayIndex}
          aria-valuetext={`Tag ${dayIndex} von ${totalDays}`}
        >
          <div className="h-1 bg-primary" style={{ width: `${(dayIndex / totalDays) * 100}%` }} />
        </div>
      )}

      <div className="flex border-t border-subtle">
        <button
          type="button"
          onClick={onOpenPackliste}
          className="flex flex-1 items-center justify-center gap-2 px-3 py-2.5 text-brand-heading transition-colors hover:bg-muted"
        >
          <ListChecks className="h-4 w-4 shrink-0" aria-hidden />
          <span className="text-sm font-semibold">{t('packliste')}</span>
        </button>
        {mapAvailable && (
          <button
            type="button"
            onClick={onToggleMap}
            aria-expanded={mapOpen}
            aria-controls="urlaub-karte"
            className={cn(
              'flex flex-1 items-center justify-center gap-2 border-l border-subtle px-3 py-2.5 text-sm font-semibold text-brand-heading transition-colors hover:bg-muted',
              mapOpen && 'bg-brand-muted'
            )}
          >
            <MapIcon className="h-4 w-4 shrink-0" aria-hidden />
            {mapOpen ? 'Karte ausblenden' : 'Karte'}
          </button>
        )}
      </div>

      <ResponsiveModal open={mitOpen} onOpenChange={setMitOpen} title="Mitreisende" description={vacation.titel}>
        <div className="space-y-4 pb-2">
          {groups.map((group) => (
            <div key={group.id} className="space-y-2">
              {groups.length > 1 && (
                <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{group.name}</p>
              )}
              <ul className="flex flex-wrap gap-2">
                {group.members.map((m) => (
                  <li
                    key={m.id}
                    className="inline-flex items-center gap-2 rounded-full border border-subtle bg-card py-1 pl-1 pr-3 text-sm shadow-sm"
                  >
                    <span
                      className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[10px] font-bold"
                      style={getMitreisenderAvatarStyle(m, mitreisende.indexOf(m))}
                      aria-hidden
                    >
                      {getInitials(m.name, allNames)}
                    </span>
                    {m.name}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </ResponsiveModal>
    </div>
  )
}
