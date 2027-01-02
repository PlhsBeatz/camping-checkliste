'use client'

import { useTranslations } from 'next-intl'
import { Check, Copy, Map as MapIcon, Sun, Trash2, TriangleAlert } from 'lucide-react'
import { toast } from 'sonner'
import { useKopieren } from '@/hooks/use-kopieren'
import { BuchungsFelder } from '@/components/buchungs-formular'
import { StayDateRangePicker } from '@/components/stay-date-range-picker'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import type { StayBookingFields } from '@/lib/booking-types'
import type { Campingplatz } from '@/lib/db/types'
import { formatLand } from '@/lib/i18n/format'
import { buildPlatzplanUrl } from '@/lib/platzplan-url'
import type { StationsHinweis } from '@/lib/urlaub-etappen'

export type StayDraft = {
  key: string
  campingplatzId: string
  /** 'yyyy-MM-dd' oder '' */
  startDatum: string
  endDatum: string
}

/** Eine Station: Zeitraum, Buchung und was sich dort nachsehen lässt. */
export function StationBereich({
  stay,
  campingplatz,
  hinweis,
  buchung,
  gespeichert,
  onDatum,
  onBuchung,
  onEntfernen,
}: {
  stay: StayDraft
  campingplatz: Campingplatz | undefined
  hinweis: StationsHinweis | undefined
  buchung: StayBookingFields
  /** Schon auf dem Server – erst dann gibt es die Sonnen-Vorschau */
  gespeichert: boolean
  onDatum: (startDatum: string, endDatum: string) => void
  onBuchung: (buchung: StayBookingFields) => void
  onEntfernen: () => void
}) {
  const t = useTranslations('urlaube.form')
  const tb = useTranslations('buchung.panel')
  const platznummer = buchung.platznummer?.trim() ?? ''
  const platzplanUrl = campingplatz ? buildPlatzplanUrl(campingplatz, platznummer) : null

  const { kopiert, kopiere } = useKopieren()
  const kopieren = async () => {
    if (!(await kopiere(platznummer))) toast.error(t('kopierenFehlgeschlagen'))
  }

  return (
    <div className="space-y-5">
      {campingplatz && (
        <p className="-mt-1 text-sm text-muted-foreground md:-mt-3">
          {[campingplatz.ort, campingplatz.bundesland, formatLand(campingplatz.land)].filter(Boolean).join(', ')}
        </p>
      )}
      {hinweis && (
        <p className="flex items-center gap-2 rounded-lg bg-brand-orange/10 px-3.5 py-2.5 text-sm text-accent-orange">
          <TriangleAlert className="h-4 w-4 shrink-0" aria-hidden />
          {hinweis.art === 'luecke' ? t('lueckeDavor', { count: hinweis.naechte }) : t('ueberlappung')}
        </p>
      )}
      <div className="space-y-1.5">
        <Label>{t('zeitraum')}</Label>
        <StayDateRangePicker
          startDatum={stay.startDatum}
          endDatum={stay.endDatum}
          onChange={onDatum}
          dialogTitle={t('zeitraumWaehlen')}
          emptyLabel={t('zeitraumWaehlen')}
          size="default"
        />
      </div>
      <section className="space-y-3">
        <h4 className="text-sm font-semibold">{tb('buchung')}</h4>
        <BuchungsFelder id={stay.key} form={buchung} onChange={onBuchung} />
      </section>
      <div className="flex flex-wrap gap-2">
        {platzplanUrl && (
          <Button type="button" variant="outline" className="h-11" asChild>
            <a href={platzplanUrl} target="_blank" rel="noopener noreferrer">
              <MapIcon className="mr-1.5 h-4 w-4" />
              {tb('platzplan')}
            </a>
          </Button>
        )}
        {gespeichert && (
          <Button type="button" variant="outline" className="h-11" asChild>
            {/* Eigener Tab, damit noch nicht Gespeichertes hier erhalten bleibt */}
            <a
              href={`/tools/sonnen-ausrichtung?mode=planung&stayId=${encodeURIComponent(stay.key)}`}
              target="_blank"
              rel="noopener"
            >
              <Sun className="mr-1.5 h-4 w-4" />
              {tb('sonnenVorschau')}
            </a>
          </Button>
        )}
        {platznummer && (
          <Button type="button" variant="outline" className="h-11" onClick={() => void kopieren()}>
            {kopiert ? <Check className="mr-1.5 h-4 w-4" /> : <Copy className="mr-1.5 h-4 w-4" />}
            <span aria-live="polite">{kopiert ? t('platznummerKopiert') : t('platznummerKopieren')}</span>
          </Button>
        )}
      </div>
      <Button
        type="button"
        variant="ghost"
        className="-ml-3 h-11 text-destructive hover:text-destructive"
        onClick={onEntfernen}
      >
        <Trash2 className="mr-1.5 h-4 w-4" />
        {t('stationEntfernen')}
      </Button>
    </div>
  )
}
