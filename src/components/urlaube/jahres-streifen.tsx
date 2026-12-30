'use client'

import { useState } from 'react'
import Link from 'next/link'
import { parseISO } from 'date-fns'
import { ChevronDown } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { Aufklappen } from '@/components/aufklappen'
import { EntityThumb } from '@/components/entity-thumb'
import { firstCampingplatzCoverSrc } from '@/lib/campingplatz-photo-url'
import type { UrlaubCampingplatz, Vacation } from '@/lib/db/types'
import { formatDate, formatDateRange } from '@/lib/i18n/format'
import { stayNights } from '@/lib/stay-format'
import { lageImJahr, type UrlaubsJahr } from '@/lib/urlaubsliste'
import { cn } from '@/lib/utils'

const MONATE = Array.from({ length: 12 }, (_, i) => new Date(2026, i, 15))

/** Reisen eines Jahres auf einer Monatsachse – nur Grafik, die Angaben stehen daneben als Text */
function Streifen({ urlaube }: { urlaube: Vacation[] }) {
  return (
    <span className="relative block h-3.5 w-full" aria-hidden>
      <span className="grid h-full grid-cols-12 gap-px overflow-hidden rounded">
        {MONATE.map((m) => (
          <span key={m.getMonth()} className="bg-muted" />
        ))}
      </span>
      {urlaube.map((v) => {
        const { links, breite } = lageImJahr(v)
        return (
          <span
            key={v.id}
            className="absolute inset-y-0 min-w-2 rounded bg-brand-band"
            style={{ left: `min(${links}%, calc(100% - 0.5rem))`, width: `${breite}%` }}
          />
        )
      })}
    </span>
  )
}

function VergangenerUrlaub({ vacation, plaetze }: { vacation: Vacation; plaetze: UrlaubCampingplatz[] | undefined }) {
  const t = useTranslations('urlaube.liste')
  const orte = [...new Set((plaetze ?? []).map((p) => p.ort).filter(Boolean))].join(', ')
  return (
    <li className="min-w-0">
      <Link
        href={`/urlaube/${vacation.id}`}
        prefetch={false}
        className="-mx-2 flex min-w-0 items-center gap-3 rounded-lg px-2 py-2 transition-colors hover:bg-muted"
      >
        <EntityThumb src={firstCampingplatzCoverSrc(plaetze, 160)} size="md" fallbackIcon="event" />
        <span className="min-w-0 flex-1 space-y-0.5">
          <span className="block truncate text-[15px] font-semibold leading-5">{vacation.titel}</span>
          <span className="block text-[13px] leading-[18px] text-muted-foreground">
            {formatDateRange(parseISO(vacation.startdatum), parseISO(vacation.enddatum), {
              day: 'numeric',
              month: 'short',
            })}
            {' · '}
            {t('naechte', { anzahl: stayNights(vacation.startdatum, vacation.enddatum) })}
          </span>
          {orte ? (
            <span className="block truncate text-[13px] leading-[18px] text-muted-foreground">{orte}</span>
          ) : null}
        </span>
      </Link>
    </li>
  )
}

/**
 * Vergangene Urlaube als ein Streifen je Jahr. Immer höchstens ein Jahr offen (anfangs das neueste);
 * mit `alleOffen` (Filter auf einen Campingplatz) anfangs alle, einzeln zuklappbar.
 */
export function JahresStreifen({
  jahre,
  plaetze,
  alleOffen = false,
}: {
  jahre: UrlaubsJahr[]
  plaetze: Record<string, UrlaubCampingplatz[]> | undefined
  alleOffen?: boolean
}) {
  const t = useTranslations('urlaube.liste')
  /** `null` = Ausgangszustand */
  const [auswahl, setAuswahl] = useState<number[] | null>(null)
  const offen = auswahl ?? (alleOffen ? jahre.map((j) => j.jahr) : jahre.slice(0, 1).map((j) => j.jahr))

  const umschalten = (jahr: number) => {
    if (offen.includes(jahr)) setAuswahl(offen.filter((j) => j !== jahr))
    else setAuswahl(alleOffen ? [...offen, jahr] : [jahr])
  }

  return (
    <div className="divide-y divide-border overflow-hidden rounded-xl border border-subtle bg-card shadow-sm">
      <div className="grid grid-cols-12 px-4 pb-2 pt-3 text-xs text-muted-foreground md:pl-[200px] md:pr-[50px]" aria-hidden>
        {MONATE.map((m) => (
          <span key={m.getMonth()}>
            <span className="md:hidden">{formatDate(m, { month: 'narrow' })}</span>
            <span className="hidden md:inline">{formatDate(m, { month: 'short' })}</span>
          </span>
        ))}
      </div>
      {jahre.map(({ jahr, urlaube, naechte }) => {
        const istOffen = offen.includes(jahr)
        const panelId = `urlaube-${jahr}`
        return (
          <div key={jahr}>
            <h3>
              <button
                type="button"
                aria-expanded={istOffen}
                aria-controls={istOffen ? panelId : undefined}
                onClick={() => umschalten(jahr)}
                className="grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2.5 px-4 py-3.5 text-left transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring md:grid-cols-[10rem_minmax(0,1fr)_auto] md:pl-6"
              >
                <span className="flex items-baseline gap-2 md:block">
                  <span className="text-base font-bold tabular-nums text-brand-heading">{jahr}</span>{' '}
                  <span className="text-[13px] text-muted-foreground md:block">
                    {t('reisenNaechte', { reisen: urlaube.length, naechte })}
                  </span>
                </span>
                <span className="order-last col-span-2 md:order-none md:col-span-1">
                  <Streifen urlaube={urlaube} />
                </span>
                <ChevronDown
                  className={cn('h-[18px] w-[18px] text-muted-foreground transition-transform', !istOffen && '-rotate-90')}
                  aria-hidden
                />
              </button>
            </h3>
            <Aufklappen offen={istOffen}>
              <ul id={panelId} className="grid gap-x-6 px-4 pb-3 sm:grid-cols-2 md:px-6 2xl:grid-cols-3">
                {urlaube.map((v) => (
                  <VergangenerUrlaub key={v.id} vacation={v} plaetze={plaetze?.[v.id]} />
                ))}
              </ul>
            </Aufklappen>
          </div>
        )
      })}
    </div>
  )
}
