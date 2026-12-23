'use client'

import { useState } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import { parseISO } from 'date-fns'
import { useTranslations } from 'next-intl'
import { ListChecks, MapPin, Route } from 'lucide-react'
import { BookingStatusBadge } from '@/components/booking-status-badge'
import { Button } from '@/components/ui/button'
import { Progress } from '@/components/ui/progress'
import { Skeleton } from '@/components/ui/skeleton'
import { firstCampingplatzCoverSrc } from '@/lib/campingplatz-photo-url'
import type { UrlaubCampingplatz, Vacation } from '@/lib/db/types'
import { formatDate, formatDateRange, formatLand, formatNumber } from '@/lib/i18n/format'
import { stayNights } from '@/lib/stay-format'
import { getDepartureDate } from '@/lib/trip-readiness'
import { istLaufend, platzHeute, reisetag, tageBisAbfahrt } from '@/lib/urlaubsliste'
import { cn } from '@/lib/utils'

export type Packstand = { packed: number; total: number; percent: number }

/** Mehr Plätze stehen im Reiseplan */
const MAX_PLAETZE = 3
/** Bis zu dieser Länge ein Abschnitt je Reisetag, darüber ein durchgehender Balken */
const MAX_TAGESABSCHNITTE = 31

type Props = {
  vacation: Vacation
  today: string
  /** `undefined` = noch nicht geladen */
  plaetze: UrlaubCampingplatz[] | undefined
  /** Plätze bzw. Packstand laden gerade → Platz freihalten, damit die Karte nicht springt */
  plaetzeLaden: boolean
  packstand: Packstand | undefined
  packstandLaedt: boolean
  onOpenPackliste: () => void
}

/**
 * Kopf der Urlaubsliste: laufender bzw. nächster Urlaub mit Foto, Countdown und Direktzugriff.
 * Die ganze Karte öffnet die Detailseite (Fläche des Titel-Links); die Buttons liegen darüber.
 */
export function NaechsterUrlaubCard({
  vacation,
  today,
  plaetze,
  plaetzeLaden,
  packstand,
  packstandLaedt,
  onOpenPackliste,
}: Props) {
  const t = useTranslations('urlaube.liste')
  const laufend = istLaufend(vacation, today)
  const tag = laufend ? reisetag(vacation, today) : null
  const tageBis = tageBisAbfahrt(vacation, today)
  const coverUrl = firstCampingplatzCoverSrc(plaetze, 800)
  /** Lädt das Foto nicht, lieber ohne Bild als mit leerer Fläche */
  const [defektesCover, setDefektesCover] = useState<string | null>(null)
  const href = `/urlaube/${vacation.id}`

  const eckdaten = [t('naechte', { anzahl: stayNights(vacation.startdatum, vacation.enddatum) })]
  if (plaetze?.length) eckdaten.push(t('plaetze', { anzahl: plaetze.length }))
  /** Anfahrt von zu Hause zum ersten Platz, falls bekannt */
  const anfahrtKm = plaetze?.[0]?.anfahrt_km ?? null
  if (anfahrtKm != null && !laufend) eckdaten.push(t('anfahrt', { km: formatNumber(Math.round(anfahrtKm)) }))

  const aktuellerPlatz = laufend && plaetze ? platzHeute(plaetze, today) : null
  const gezeigtePlaetze = aktuellerPlatz ? [aktuellerPlatz] : (plaetze ?? []).slice(0, MAX_PLAETZE)
  const weiterePlaetze = aktuellerPlatz ? 0 : (plaetze?.length ?? 0) - gezeigtePlaetze.length

  const eyebrow = !laufend
    ? t('alsNaechstes')
    : getDepartureDate(vacation) === today
      ? t('heuteLos')
      : t('unterwegs')

  return (
    <section
      aria-labelledby="naechster-urlaub-titel"
      className="relative overflow-hidden rounded-xl border border-subtle bg-card shadow-sm transition-colors has-[[data-kartenlink]:hover]:bg-muted md:flex"
    >
      {coverUrl && coverUrl !== defektesCover ? (
        <div className="relative h-40 bg-muted md:h-auto md:min-h-[13rem] md:w-[31%] md:max-w-[18rem] md:shrink-0">
          <Image
            src={coverUrl}
            alt=""
            width={800}
            height={480}
            unoptimized
            onError={() => setDefektesCover(coverUrl)}
            className="absolute inset-0 h-full w-full object-cover"
          />
        </div>
      ) : plaetzeLaden ? (
        <Skeleton className="h-40 rounded-none md:h-auto md:min-h-[13rem] md:w-[31%] md:max-w-[18rem] md:shrink-0" />
      ) : null}

      <div className="min-w-0 flex-1 space-y-3.5 p-4 md:px-5">
        <div className="flex items-start gap-4">
          <div className="min-w-0 flex-1 space-y-1">
            <p className="text-[13px] font-semibold leading-tight text-accent-orange">{eyebrow}</p>
            <h2
              id="naechster-urlaub-titel"
              className="text-balance break-words text-xl font-bold leading-tight text-brand-heading"
            >
              <Link
                href={href}
                prefetch={false}
                data-kartenlink
                className="after:absolute after:inset-0 after:z-[1] after:rounded-xl hover:underline focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-ring"
              >
                {vacation.titel}
              </Link>
            </h2>
            <div className="md:flex md:flex-wrap md:items-baseline md:gap-x-2.5">
              <p className="text-sm">
                {formatDateRange(parseISO(vacation.startdatum), parseISO(vacation.enddatum), {
                  day: 'numeric',
                  month: 'long',
                  year: 'numeric',
                })}
              </p>
              <p className="text-[13px] text-muted-foreground">{eckdaten.join(' · ')}</p>
            </div>
          </div>
          {tag ? (
            <p className="shrink-0 text-center text-xs font-semibold text-accent-orange">
              {t.rich('tagVon', {
                tag: tag.tag,
                gesamt: tag.gesamt,
                zahl: (chunks) => <span className="block text-3xl font-bold leading-8 tabular-nums">{chunks}</span>,
              })}
            </p>
          ) : !laufend ? (
            <p className="shrink-0 text-center text-xs font-semibold text-accent-orange">
              {t.rich('countdown', {
                tage: tageBis,
                zahl: (chunks) => <span className="block text-3xl font-bold leading-8 tabular-nums">{chunks}</span>,
              })}
            </p>
          ) : null}
        </div>

        {tag && tag.gesamt <= MAX_TAGESABSCHNITTE ? (
          <div className="flex gap-[3px]" aria-hidden>
            {Array.from({ length: tag.gesamt }, (_, i) => (
              <span
                key={i}
                className={cn(
                  'h-1.5 flex-1 rounded-full',
                  i + 1 < tag.tag ? 'bg-brand-band' : i + 1 === tag.tag ? 'bg-accent-orange' : 'bg-muted'
                )}
              />
            ))}
          </div>
        ) : tag ? (
          <Progress value={(tag.tag / tag.gesamt) * 100} aria-label={t('reisefortschritt')} className="h-1.5" />
        ) : null}

        {/* Plätze und Packstand stehen nebeneinander, sobald beide passen */}
        <div className="flex flex-wrap items-center gap-x-8 gap-y-3">
          {gezeigtePlaetze.length > 0 ? (
            <ul className="min-w-0 flex-1 basis-64 divide-y divide-border">
              {gezeigtePlaetze.map((p) => (
                <li key={p.id} className="flex items-center gap-2.5 py-2 first:pt-0 last:pb-0">
                  <MapPin className="h-[18px] w-[18px] shrink-0 text-brand-heading" aria-hidden />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{p.name}</p>
                    <p className="truncate text-[13px] text-muted-foreground">
                      {aktuellerPlatz?.aufenthalt_bis
                        ? t('abreise', {
                            datum: formatDate(parseISO(aktuellerPlatz.aufenthalt_bis), {
                              weekday: 'short',
                              day: 'numeric',
                              month: 'long',
                            }),
                          })
                        : [p.ort, formatLand(p.land)].filter(Boolean).join(', ')}
                    </p>
                  </div>
                  {!laufend ? <BookingStatusBadge status={p.buchungsstatus} className="shrink-0" /> : null}
                </li>
              ))}
              {weiterePlaetze > 0 ? (
                <li className="py-2 text-[13px] text-muted-foreground">
                  {t('weiterePlaetze', { anzahl: weiterePlaetze })}
                </li>
              ) : null}
            </ul>
          ) : plaetzeLaden ? (
            <Skeleton className="h-[39px] flex-1 basis-64 rounded-lg" />
          ) : plaetze ? (
            <p className="flex-1 basis-64 text-[13px] text-muted-foreground">{t('keineCampingplaetze')}</p>
          ) : null}

          {!laufend && packstand && packstand.total > 0 ? (
            <div className="flex-1 basis-52 space-y-1.5">
              <p className="flex justify-between gap-3 text-[13px] text-muted-foreground">
                <span>{t('packliste')}</span>
                <span className="tabular-nums">
                  {t('gepackt', { gepackt: packstand.packed, gesamt: packstand.total })}
                </span>
              </p>
              <Progress value={packstand.percent} aria-label={t('packfortschritt')} className="h-1.5" />
            </div>
          ) : !laufend && packstandLaedt ? (
            <Skeleton className="h-8 flex-1 basis-52" />
          ) : null}
        </div>

        {/* Unterwegs zählt der Reiseplan mehr als die Packliste */}
        <div className={cn('relative z-[2] flex gap-2', laufend && 'flex-row-reverse md:justify-end')}>
          <Button
            type="button"
            variant={laufend ? 'outline' : 'default'}
            className="h-11 flex-1 md:h-9 md:flex-none"
            onClick={onOpenPackliste}
          >
            <ListChecks className="mr-2 h-4 w-4" aria-hidden />
            {t('packliste')}
          </Button>
          <Button asChild variant={laufend ? 'default' : 'outline'} className="h-11 flex-1 md:h-9 md:flex-none">
            <Link href={href} prefetch={false}>
              <Route className="mr-2 h-4 w-4" aria-hidden />
              {t('reiseplan')}
            </Link>
          </Button>
        </div>
      </div>
    </section>
  )
}
