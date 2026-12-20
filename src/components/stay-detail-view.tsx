'use client'

import { formatLand } from '@/lib/i18n/format'
import { useTranslations } from 'next-intl'
import Link from 'next/link'
import { useState } from 'react'
import { ExternalLink, Map as MapIcon, Pencil, Sunrise, Tent } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { ResponsiveModal } from '@/components/ui/responsive-modal'
import { EntityThumb } from '@/components/entity-thumb'
import { StayWeather } from '@/components/stay-weather'
import { StayBookingDetails } from '@/components/stay-booking-details'
import { StayBookingForm } from '@/components/camping-stay-booking-panel'
import { StayEmailList } from '@/components/stay-email-list'
import { BookingStatusBadge } from '@/components/booking-status-badge'
import { useBottomToast } from '@/components/undo-toast'
import type { VacationCampingStay } from '@/lib/db/types'
import type { UrlaubCampingplatzEmail } from '@/lib/booking-types'
import { campingplatzListThumbnailSrc } from '@/lib/campingplatz-photo-url'
import { buildPlatzplanUrl } from '@/lib/platzplan-url'
import { formatNights, formatStayDateRange, stayNights } from '@/lib/stay-format'

export const STAY_TABS = ['wetter', 'buchung', 'emails'] as const
export type StayTab = (typeof STAY_TABS)[number]

/** Wetter gibt es nur für laufende/künftige Aufenthalte mit Koordinaten. */
export function stayHasWeather(stay: VacationCampingStay, today: string) {
  const cp = stay.campingplatz
  return (
    cp.lat != null &&
    cp.lng != null &&
    Boolean(stay.start_datum) &&
    Boolean(stay.end_datum) &&
    stay.end_datum!.slice(0, 10) >= today
  )
}

/** Gewünschten Tab prüfen – ungültig oder nicht verfügbar → Wetter (falls vorhanden), sonst Buchung. */
export function resolveStayTab(requested: string | null, hasWeather: boolean): StayTab {
  const valid = STAY_TABS.find((t) => t === requested)
  if (valid && (valid !== 'wetter' || hasWeather)) return valid
  return hasWeather ? 'wetter' : 'buchung'
}

type Props = {
  stay: VacationCampingStay
  emails: UrlaubCampingplatzEmail[]
  canEdit: boolean
  today: string
  tab: StayTab
  onTabChange: (tab: StayTab) => void
  /** Nach dem Speichern der Buchung (Detail neu laden) */
  onSaved: () => void
}

/** Station eines Urlaubs: Eckdaten, Links und Tabs Wetter · Buchung · E-Mails. */
export function StayDetailView({ stay, emails, canEdit, today, tab, onTabChange, onSaved }: Props) {
  const t = useTranslations('buchung.station')
  const [editOpen, setEditOpen] = useState(false)
  const { showBottomToast, bottomToast } = useBottomToast()
  const cp = stay.campingplatz
  const nights = stayNights(stay.start_datum, stay.end_datum)
  const platzplanUrl = buildPlatzplanUrl(cp, stay.platznummer)
  const hasWeather = stayHasWeather(stay, today)

  return (
    <div className="space-y-4">
      <div className="flex items-start gap-3">
        <EntityThumb src={campingplatzListThumbnailSrc(cp)} size="md" />
        <div className="min-w-0 flex-1 space-y-0.5">
          <p className="text-sm text-muted-foreground">
            {[cp.ort, formatLand(cp.land)].filter(Boolean).join(', ')}
            {cp.bundesland && ` (${cp.bundesland})`}
          </p>
          <p className="text-sm font-medium text-brand-heading">
            {formatStayDateRange(stay.start_datum, stay.end_datum)}
            {nights > 0 && ` · ${formatNights(nights)}`}
          </p>
          <div className="pt-1">
            <BookingStatusBadge status={stay.buchungsstatus} />
          </div>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        <Button variant="outline" size="sm" className="gap-1.5 bg-card hover:bg-muted" asChild>
          <Link href={`/campingplaetze/${cp.id}`}>
            <Tent className="h-4 w-4" aria-hidden />
            {t('campingplatz')}
          </Link>
        </Button>
        {platzplanUrl && (
          <Button variant="outline" size="sm" className="gap-1.5 bg-card hover:bg-muted" asChild>
            <a href={platzplanUrl} target="_blank" rel="noopener noreferrer">
              <MapIcon className="h-4 w-4" aria-hidden />
              {t('platzplan')}
              <ExternalLink className="h-3 w-3 opacity-70" aria-hidden />
            </a>
          </Button>
        )}
        <Button variant="outline" size="sm" className="gap-1.5 bg-card hover:bg-muted" asChild>
          <Link href={`/tools/sonnen-ausrichtung?mode=planung&stayId=${encodeURIComponent(stay.id)}`}>
            <Sunrise className="h-4 w-4" aria-hidden />
            {t('sonnenVorschau')}
          </Link>
        </Button>
      </div>

      <Tabs value={tab} onValueChange={(v) => onTabChange(v as StayTab)}>
        <TabsList className="grid h-auto w-full grid-flow-col auto-cols-fr">
          {hasWeather && <TabsTrigger value="wetter">{t('tabWetter')}</TabsTrigger>}
          <TabsTrigger value="buchung">{t('tabBuchung')}</TabsTrigger>
          <TabsTrigger value="emails">{t('tabEmails', { count: emails.length })}</TabsTrigger>
        </TabsList>

        {hasWeather && (
          <TabsContent value="wetter" className="mt-4">
            <StayWeather lat={cp.lat} lng={cp.lng} start={stay.start_datum} end={stay.end_datum} />
          </TabsContent>
        )}

        <TabsContent value="buchung" className="mt-4 space-y-3">
          <StayBookingDetails stay={stay} />
          {canEdit && (
            <Button variant="outline" className="w-full gap-1.5 bg-card hover:bg-muted" onClick={() => setEditOpen(true)}>
              <Pencil className="h-4 w-4" aria-hidden />
              {t('buchungBearbeiten')}
            </Button>
          )}
        </TabsContent>

        <TabsContent value="emails" className="mt-4 space-y-3">
          <StayEmailList emails={emails} />
          {canEdit && (
            <p className="text-center text-xs text-muted-foreground">
              {t('neueEmailsHinweis')}
            </p>
          )}
        </TabsContent>
      </Tabs>

      {canEdit && (
        <ResponsiveModal
          open={editOpen}
          onOpenChange={setEditOpen}
          title="Buchung bearbeiten"
          description={cp.name}
          contentClassName="sm:max-w-lg"
        >
          <div className="p-2 -m-2">
            <StayBookingForm
              stay={stay}
              onCancel={() => setEditOpen(false)}
              onSaved={() => {
                setEditOpen(false)
                showBottomToast('Buchungsdaten gespeichert')
                onSaved()
              }}
            />
          </div>
        </ResponsiveModal>
      )}
      {bottomToast}
    </div>
  )
}
