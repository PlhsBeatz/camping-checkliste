'use client'

import { useState } from 'react'
import Link from 'next/link'
import { ChevronDown } from 'lucide-react'
import type { VacationCampingStay } from '@/lib/db/types'
import type { UrlaubCampingplatzEmail } from '@/lib/booking-types'
import { BUCHUNGSSTATUS_LABELS, type Buchungsstatus } from '@/lib/booking-types'
import { formatBookingMoney } from '@/lib/booking-format'
import { campingplatzListThumbnailSrc } from '@/lib/campingplatz-photo-url'
import { buildPlatzplanUrl } from '@/lib/platzplan-url'
import { CampingStayBookingPanel } from '@/components/camping-stay-booking-panel'
import { StayEmailsDialog, stayActionButtonClass } from '@/components/stay-emails-dialog'
import { Button } from '@/components/ui/button'
import { ListTile } from '@/components/list-tile'
import { EntityThumb } from '@/components/entity-thumb'
import { StayWeather } from '@/components/stay-weather'
import { useAppCalendarDay } from '@/hooks/use-app-calendar-day'
import { cn } from '@/lib/utils'

type Props = {
  stay: VacationCampingStay
  emails?: UrlaubCampingplatzEmail[]
  canEdit?: boolean
  onSaved?: () => void
  formatDateRange: (start: string | null, end: string | null) => string
  nights: number
}

export function VacationStayCard({
  stay,
  emails = [],
  canEdit = false,
  onSaved,
  formatDateRange,
  nights,
}: Props) {
  const [open, setOpen] = useState(false)
  const [emailsOpen, setEmailsOpen] = useState(false)
  const cp = stay.campingplatz
  const photoUrl = campingplatzListThumbnailSrc(cp)
  const platzplanUrl = buildPlatzplanUrl(cp, stay.platznummer)

  const hasBookingSummary =
    Boolean(stay.platznummer || stay.buchungsnummer || stay.buchungsstatus) ||
    stay.preis_gesamt != null ||
    Boolean(stay.buchung_abreise_extra_tag)

  // Wetter nur für laufende/künftige Aufenthalte mit Koordinaten – erst im aufgeklappten Bereich.
  const today = useAppCalendarDay()
  const hasWeather =
    cp.lat != null &&
    cp.lng != null &&
    Boolean(stay.start_datum) &&
    Boolean(stay.end_datum) &&
    stay.end_datum! >= today

  const isExpandable = hasBookingSummary || emails.length > 0 || canEdit || hasWeather

  const actionBtnClass = cn(
    'h-9 flex-1 min-w-0 text-[11px] sm:text-sm font-medium border-0 px-2',
    stayActionButtonClass()
  )

  return (
    <>
      <ListTile
        className={cn(
          'px-0 py-0 overflow-hidden',
          cp.is_archived && 'opacity-60 bg-muted/60'
        )}
      >
        <button
          type="button"
          className={cn(
            'w-full text-left px-3 py-2 flex gap-3 items-start transition-colors',
            isExpandable &&
              'hover:bg-muted hover:ring-1 hover:ring-primary/10 cursor-pointer',
            !isExpandable && 'cursor-default'
          )}
          onClick={() => isExpandable && setOpen((o) => !o)}
          aria-expanded={isExpandable ? open : undefined}
        >
          <EntityThumb src={photoUrl} size="sm" />
          <div className="space-y-1 min-w-0 flex-1">
            <span className="font-semibold text-sm truncate block">{cp.name}</span>
            <div className="text-xs text-gray-600">
              {cp.ort}, {cp.land}
              {cp.bundesland && ` (${cp.bundesland})`}
            </div>
            <div className="text-xs font-medium text-brand-heading">
              {formatDateRange(stay.start_datum, stay.end_datum)}
              {nights > 0 && ` · ${nights} ${nights === 1 ? 'Nacht' : 'Nächte'}`}
            </div>
            {hasBookingSummary && (
              <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-muted-foreground pt-0.5">
                {stay.platznummer && (
                  <span>
                    Platz <strong className="text-foreground">{stay.platznummer}</strong>
                  </span>
                )}
                {stay.buchungsnummer && <span>Buchung: {stay.buchungsnummer}</span>}
                {stay.buchungsstatus && (
                  <span>
                    {BUCHUNGSSTATUS_LABELS[stay.buchungsstatus as Buchungsstatus] ??
                      stay.buchungsstatus}
                  </span>
                )}
                {stay.preis_gesamt != null && Number.isFinite(stay.preis_gesamt) && (
                  <span className="font-medium text-foreground tabular-nums">
                    {formatBookingMoney(stay.preis_gesamt, stay.waehrung)}
                  </span>
                )}
                {Boolean(stay.buchung_abreise_extra_tag) && (
                  <span className="inline-flex items-center rounded-full bg-accent-orange/15 text-accent-orange px-1.5 py-0.5 text-[10px] font-medium">
                    +1 Tag
                  </span>
                )}
              </div>
            )}
            {!hasBookingSummary && canEdit && (
              <p className="text-xs text-muted-foreground pt-0.5">Buchung hinzufügen…</p>
            )}
          </div>
          {isExpandable && (
            <ChevronDown
              className={cn(
                'h-4 w-4 shrink-0 text-muted-foreground mt-1 transition-transform',
                open && 'rotate-180'
              )}
              aria-hidden
            />
          )}
        </button>

        {open && isExpandable && (
          <div className="border-t border-subtle px-3 py-3 space-y-3 bg-muted/15">
            <div
              className="flex flex-row flex-wrap gap-1.5 sm:gap-2"
              onClick={(e) => e.stopPropagation()}
            >
              <Button className={actionBtnClass} asChild>
                <Link href={`/campingplaetze/${cp.id}`}>Campingplatz</Link>
              </Button>
              {platzplanUrl && (
                <Button className={actionBtnClass} asChild>
                  <a href={platzplanUrl} target="_blank" rel="noopener noreferrer">
                    Platzplan
                  </a>
                </Button>
              )}
              <Button
                type="button"
                className={actionBtnClass}
                onClick={() => setEmailsOpen(true)}
              >
                E-Mails ({emails.length})
              </Button>
            </div>
            {hasWeather && (
              <StayWeather
                lat={cp.lat}
                lng={cp.lng}
                start={stay.start_datum}
                end={stay.end_datum}
              />
            )}
            <CampingStayBookingPanel
              stay={stay}
              emails={emails}
              canEdit={canEdit}
              onSaved={onSaved}
              variant="expanded-details"
            />
          </div>
        )}
      </ListTile>

      <StayEmailsDialog
        open={emailsOpen}
        onOpenChange={setEmailsOpen}
        campingplatzName={cp.name}
        emails={emails}
      />
    </>
  )
}
