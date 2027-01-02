'use client'

import type { MouseEvent } from 'react'
import { useTranslations } from 'next-intl'
import { BellRing, Check, ChevronRight, ShieldAlert, Tent } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { differenceCalendarDays } from '@/lib/app-timezone'
import type { Vacation } from '@/lib/db/types'
import type { Faelligkeit } from '@/lib/db/wartung'
import { computeAlterJahre } from '@/lib/faelligkeit-status'
import { spaeterMoeglichkeiten, urlaubAmTermin } from '@/lib/wartung-termin'
import { cn } from '@/lib/utils'
import { gehoertZu, monatJahr, tagMitWochentag } from './termin-format'

export function AbschnittTitel({ id, children, anzahl }: { id?: string; children: string; anzahl?: number }) {
  return (
    <div className="mb-3 flex items-baseline justify-between gap-3 px-0.5">
      <h2 id={id} className="text-base font-bold text-brand-heading">
        {children}
      </h2>
      {anzahl != null && <span className="text-sm text-muted-foreground">{anzahl}</span>}
    </div>
  )
}

/** „noch 17 Tage“ / „seit 3 Tagen fällig“ */
export function RestTage({ termin, heute }: { termin: Faelligkeit; heute: string }) {
  const t = useTranslations('wartung.liste')
  if (!termin.naechste_faelligkeit) return null
  const tage = differenceCalendarDays(termin.naechste_faelligkeit.slice(0, 10), heute)
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold',
        tage < 0 ? 'bg-destructive/10 text-destructive' : 'bg-[hsl(var(--accent-orange)/0.15)] text-accent-orange'
      )}
    >
      {tage < 0 ? t('ueber', { count: -tage }) : t('rest', { count: tage })}
    </span>
  )
}

/** Was bei diesem Termin sonst noch zählt: Urlaub, Sicherheit, zurückgestellte Erinnerung */
export function TerminHinweise({
  termin,
  urlaube,
  heute,
}: {
  termin: Faelligkeit
  urlaube: readonly Vacation[]
  heute: string
}) {
  const t = useTranslations('wartung.liste')
  const urlaub = urlaubAmTermin(termin.naechste_faelligkeit, urlaube, heute)
  const erinnerung = termin.erinnern_ab && termin.erinnern_ab > heute ? termin.erinnern_ab : null
  if (!urlaub && !erinnerung && !termin.sicherheitsrelevant) return null
  return (
    <ul className="space-y-1.5 text-sm">
      {urlaub && (
        <li className="flex gap-2 text-accent-orange">
          <Tent className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          {urlaub.vorher ? t('urlaubVorher', { datum: tagMitWochentag(urlaub.abfahrt) }) : t('urlaubJetzt')}
        </li>
      )}
      {termin.sicherheitsrelevant && (
        <li className="flex gap-2 text-accent-orange">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          {t('sicherheit')}
        </li>
      )}
      {erinnerung && (
        <li className="flex gap-2 text-muted-foreground">
          <BellRing className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          {t('erinnerungAb', { datum: tagMitWochentag(erinnerung) })}
        </li>
      )}
    </ul>
  )
}

/** „Erledigt“ und, solange es dafür nicht zu spät ist, „Später erinnern“ */
export function TerminKnoepfe({
  termin,
  urlaube,
  heute,
  onErledigt,
  onSpaeter,
  className,
}: {
  termin: Faelligkeit
  urlaube: readonly Vacation[]
  heute: string
  onErledigt: () => void
  onSpaeter: () => void
  className?: string
}) {
  const t = useTranslations('wartung.liste')
  const spaeter = spaeterMoeglichkeiten(termin, urlaube, heute) != null
  return (
    <div className={cn('flex gap-2', className)}>
      <Button className="h-11 flex-1 lg:flex-none" onClick={onErledigt}>
        <Check className="mr-1.5 h-4 w-4" aria-hidden />
        {t('erledigt')}
      </Button>
      {spaeter && (
        <Button variant="outline" className="h-11 flex-1 lg:flex-none" onClick={onSpaeter}>
          {t('spaeter')}
        </Button>
      )}
    </div>
  )
}

interface TerminLinkProps {
  termin: Faelligkeit
  href: string
  onOeffnen: () => void
}

/** Öffnet die Detailansicht ohne Serveranfrage; mit Strg/Mittelklick als neuer Tab */
function oeffne(onOeffnen: () => void) {
  return (e: MouseEvent) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return
    e.preventDefault()
    onOeffnen()
  }
}

/** Fälliger oder bald fälliger Termin; die ganze Karte öffnet die Details. */
export function BaldKarte({
  termin,
  href,
  onOeffnen,
  urlaube,
  heute,
  darfAendern,
  onErledigt,
  onSpaeter,
}: TerminLinkProps & {
  urlaube: readonly Vacation[]
  heute: string
  darfAendern: boolean
  onErledigt: () => void
  onSpaeter: () => void
}) {
  const t = useTranslations('wartung.liste')
  const faellig = termin.naechste_faelligkeit?.slice(0, 10) ?? null
  const vorbei = faellig != null && faellig < heute
  const datum = faellig ? tagMitWochentag(faellig) : null
  const name = gehoertZu(termin)
  return (
    <div
      data-termin={termin.id}
      className="relative rounded-xl border border-subtle bg-card p-4 shadow-sm transition-colors hover:bg-muted lg:flex lg:items-center lg:gap-6 lg:px-5"
    >
      <div className="min-w-0 flex-1 space-y-2">
        <div className="flex items-start justify-between gap-3 lg:justify-start">
          <h3 className="min-w-0 break-words font-semibold text-brand-heading">
            <a
              href={href}
              onClick={oeffne(onOeffnen)}
              className="rounded-sm after:absolute after:inset-0 after:rounded-xl focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-ring"
            >
              {termin.name}
            </a>
          </h3>
          <RestTage termin={termin} heute={heute} />
        </div>
        {datum && (
          <p className="text-sm text-muted-foreground">
            {name
              ? t(vorbei ? 'gehoertWar' : 'gehoertBis', { name, datum })
              : t(vorbei ? 'war' : 'bis', { datum })}
          </p>
        )}
        <TerminHinweise termin={termin} urlaube={urlaube} heute={heute} />
      </div>
      {darfAendern && (
        <TerminKnoepfe
          termin={termin}
          urlaube={urlaube}
          heute={heute}
          onErledigt={onErledigt}
          onSpaeter={onSpaeter}
          className="relative z-[2] mt-4 shrink-0 lg:mt-0"
        />
      )}
    </div>
  )
}

/** Termin mit Zeit: eine Zeile mit Monat und Jahr */
export function ZeitZeile({ termin, href, onOeffnen, trenner }: TerminLinkProps & { trenner: boolean }) {
  const t = useTranslations('wartung.liste')
  const name = gehoertZu(termin)
  const rechts = termin.naechste_faelligkeit
    ? monatJahr(termin.naechste_faelligkeit)
    : termin.typ === 'alter_anzeige' && termin.bezug_datum
      ? t('alter', { count: computeAlterJahre(termin.bezug_datum) })
      : t('ohneTermin')
  return (
    <a
      data-termin={termin.id}
      href={href}
      onClick={oeffne(onOeffnen)}
      className={cn(
        'flex min-h-16 items-center gap-3 px-4 py-3 transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
        trenner && 'border-t border-subtle'
      )}
    >
      <span className="min-w-0 flex-1">
        <span className="block break-words font-medium text-brand-heading">{termin.name}</span>
        {name && <span className="block truncate text-sm text-muted-foreground">{name}</span>}
      </span>
      <span className="shrink-0 text-sm text-muted-foreground">{rechts}</span>
      <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
    </a>
  )
}
