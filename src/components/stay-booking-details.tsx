'use client'

import { useTranslations } from 'next-intl'
import type { ReactNode } from 'react'
import { Check, Copy } from 'lucide-react'
import { toast } from 'sonner'
import { useKopieren } from '@/hooks/use-kopieren'
import { Button } from '@/components/ui/button'
import { ListTile } from '@/components/list-tile'
import type { VacationCampingStay } from '@/lib/db/types'
import { formatBookingMoney } from '@/lib/booking-format'
import { formatCalendarDateDe } from '@/lib/booking-stay-dates'
import { BookingStatusBadge } from '@/components/booking-status-badge'
import { RestzahlungHinweis } from '@/components/restzahlung-hinweis'
import { berechneRestzahlung } from '@/lib/restzahlung'

type Entry = { label: string; value: ReactNode; wide?: boolean }

function Group({ title, entries }: { title: string; entries: Entry[] }) {
  if (entries.length === 0) return null
  return (
    <ListTile className="space-y-2">
      <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{title}</h3>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
        {entries.map((e) => (
          <div key={e.label} className={e.wide ? 'col-span-2' : undefined}>
            <dt className="text-xs text-muted-foreground">{e.label}</dt>
            <dd className="font-medium break-words">{e.value}</dd>
          </div>
        ))}
      </dl>
    </ListTile>
  )
}

function money(amount: number | null | undefined, currency: string) {
  return amount != null && Number.isFinite(amount) ? (
    <span className="tabular-nums">{formatBookingMoney(amount, currency)}</span>
  ) : null
}

/** Buchungsdaten eines Aufenthalts zum Nachlesen – gruppiert nach „Am Platz“, „Buchung & Kosten“, „Notizen“. */
export function StayBookingDetails({ stay }: { stay: VacationCampingStay }) {
  const t = useTranslations('buchung.details')
  const tf = useTranslations('buchung.form')
  const currency = stay.waehrung ?? 'EUR'

  const { kopiert, kopiere } = useKopieren()

  const copyPlatznummer = async () => {
    if (stay.platznummer && !(await kopiere(stay.platznummer))) toast.error(t('kopierenFehler'))
  }

  const amPlatz: Entry[] = []
  if (stay.platznummer) {
    amPlatz.push({
      label: tf('platznummer'),
      value: (
        <span className="inline-flex items-center gap-1">
          {stay.platznummer}
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-7 w-7"
            onClick={() => void copyPlatznummer()}
            aria-label={kopiert ? t('nummerKopiert') : t('nummerKopieren')}
          >
            {kopiert ? <Check className="h-3.5 w-3.5 text-brand-heading" /> : <Copy className="h-3.5 w-3.5" />}
          </Button>
        </span>
      ),
    })
  }
  if (stay.zugangscode) amPlatz.push({ label: tf('zugangscode'), value: stay.zugangscode })
  if (stay.checkin_zeit) amPlatz.push({ label: tf('checkin'), value: stay.checkin_zeit })
  if (stay.checkout_zeit) amPlatz.push({ label: tf('checkout'), value: stay.checkout_zeit })
  if (stay.unterkunftstyp) amPlatz.push({ label: tf('unterkunftstyp'), value: stay.unterkunftstyp })
  if (stay.kontakt_platz) amPlatz.push({ label: tf('kontaktPlatz'), value: stay.kontakt_platz })

  const buchung: Entry[] = []
  if (stay.buchungsstatus) {
    buchung.push({ label: tf('status'), value: <BookingStatusBadge status={stay.buchungsstatus} /> })
  }
  if (stay.buchungsnummer) buchung.push({ label: tf('buchungsnummer'), value: stay.buchungsnummer })
  const preis = money(stay.preis_gesamt, currency)
  if (preis) buchung.push({ label: tf('preisGesamt'), value: preis })
  const anzahlung = money(stay.anzahlung_betrag, currency)
  if (anzahlung) buchung.push({ label: tf('anzahlung'), value: anzahlung })
  if (stay.buchungsdatum) {
    buchung.push({ label: tf('gebuchtAm'), value: formatCalendarDateDe(stay.buchungsdatum) })
  }
  if (stay.stornierungsfrist) {
    buchung.push({ label: tf('stornierungsfrist'), value: formatCalendarDateDe(stay.stornierungsfrist) })
  }
  if (stay.buchung_abreise_extra_tag) {
    buchung.push({
      label: t('abreiseLautBuchung'),
      wide: true,
      value: (
        <span className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center rounded-full bg-brand-orange/15 text-accent-orange px-2 py-0.5 text-[11px] font-medium">
            {t('extraTag')}
          </span>
          {stay.buchung_end_datum && (
            <span className="text-xs font-normal text-muted-foreground">
              {t('gebuchtBis', { date: formatCalendarDateDe(stay.buchung_end_datum) })}
            </span>
          )}
        </span>
      ),
    })
  }

  const notizen: Entry[] = stay.notizen_buchung
    ? [{ label: tf('notizen'), value: <span className="font-normal">{stay.notizen_buchung}</span>, wide: true }]
    : []

  const rest = berechneRestzahlung(stay)
  const faelligAm = stay.restzahlung_faellig_am?.trim() || null
  const restzahlung =
    rest.offen && (rest.betrag !== null || faelligAm) ? (
      <RestzahlungHinweis betrag={rest.betrag} waehrung={currency} faelligAm={faelligAm} />
    ) : null

  if (!restzahlung && amPlatz.length + buchung.length + notizen.length === 0) {
    return <p className="text-sm text-muted-foreground">{t('keineDaten')}</p>
  }

  return (
    <div className="space-y-3">
      {restzahlung}
      <Group title={t('amPlatz')} entries={amPlatz} />
      <Group title={t('buchungKosten')} entries={buchung} />
      <Group title={t('notizen')} entries={notizen} />
    </div>
  )
}
