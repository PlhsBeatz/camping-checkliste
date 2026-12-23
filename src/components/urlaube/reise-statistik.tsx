'use client'

import type { ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { CountryFlag } from '@/components/country-flag'
import { Skeleton } from '@/components/ui/skeleton'
import type { UrlaubCampingplatz, Vacation } from '@/lib/db/types'
import { formatLand, formatNumber } from '@/lib/i18n/format'
import { reiseStatistik } from '@/lib/urlaubsliste'

/** Mehr Länder passen nicht neben die Liste */
const MAX_LAENDER = 4

function Zahl({ wert, label }: { wert: number | null; label: string }) {
  return (
    <div className="flex flex-col-reverse">
      <dt className="text-[13px] text-muted-foreground">{label}</dt>
      <dd className="text-2xl font-bold leading-8 tabular-nums text-brand-heading">
        {wert == null ? <Skeleton className="my-1 h-6 w-10" /> : formatNumber(wert)}
      </dd>
    </div>
  )
}

function Eintrag({ label, wert, zusatz }: { label: string; wert: ReactNode; zusatz: string }) {
  return (
    <div className="px-4 py-3">
      <dt className="text-[13px] text-muted-foreground">{label}</dt>
      <dd>
        <span className="block break-words text-sm font-semibold">{wert}</span>
        <span className="block text-[13px] text-muted-foreground">{zusatz}</span>
      </dd>
    </div>
  )
}

/**
 * Randspalte der Urlaubsliste: Zahlen zu den abgeschlossenen Urlauben. Rechnet nur mit den
 * bereits geladenen Listen – keine eigene Abfrage. `plaetze` ist `undefined`, solange sie laden.
 */
export function ReiseStatistik({
  vergangene,
  plaetze,
}: {
  vergangene: Vacation[]
  plaetze: Record<string, UrlaubCampingplatz[]> | undefined
}) {
  const t = useTranslations('urlaube.liste.statistik')
  const { reisen, naechte, anzahlPlaetze, laender, stammplatz, laengste } = reiseStatistik(vergangene, plaetze ?? {})

  return (
    <section
      aria-labelledby="urlaube-statistik"
      className="divide-y divide-border rounded-xl border border-subtle bg-card shadow-sm"
    >
      <div className="px-4 pb-4 pt-3.5">
        <h2 id="urlaube-statistik" className="text-base font-bold text-brand-heading">
          {t('titel')}
        </h2>
        <dl className="mt-3 grid grid-cols-4 gap-x-4 gap-y-3 xl:grid-cols-2">
          <Zahl wert={reisen} label={t('reisen', { anzahl: reisen })} />
          <Zahl wert={naechte} label={t('naechte', { anzahl: naechte })} />
          <Zahl wert={plaetze ? anzahlPlaetze : null} label={t('plaetze', { anzahl: anzahlPlaetze })} />
          <Zahl wert={plaetze ? laender.length : null} label={t('laender', { anzahl: laender.length })} />
        </dl>
      </div>

      {laender.length > 0 ? (
        <div className="px-4 py-3">
          <h3 className="text-[13px] text-muted-foreground">{t('reisenJeLand')}</h3>
          <ul className="mt-2 space-y-2.5">
            {laender.slice(0, MAX_LAENDER).map(({ land, anzahl }) => (
              <li key={land} className="space-y-1">
                <span className="flex items-center gap-2 text-sm">
                  <CountryFlag land={land} />
                  <span className="min-w-0 flex-1 truncate">{formatLand(land)}</span>
                  <span className="font-semibold tabular-nums">{formatNumber(anzahl)}</span>
                </span>
                <span className="block h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden>
                  <span
                    className="block h-full rounded-full bg-brand-band"
                    style={{ width: `${(anzahl / (laender[0]?.anzahl ?? anzahl)) * 100}%` }}
                  />
                </span>
              </li>
            ))}
          </ul>
          {laender.length > MAX_LAENDER ? (
            <p className="mt-2 text-[13px] text-muted-foreground">
              {t('weitereLaender', { anzahl: laender.length - MAX_LAENDER })}
            </p>
          ) : null}
        </div>
      ) : null}

      <dl className="divide-y divide-border">
        {stammplatz ? (
          <Eintrag
            label={t('stammplatz')}
            wert={stammplatz.name}
            zusatz={t('besuche', { anzahl: stammplatz.anzahl })}
          />
        ) : null}
        {laengste ? (
          <Eintrag
            label={t('laengsteReise')}
            wert={laengste.vacation.titel}
            zusatz={t('naechteJahr', {
              naechte: laengste.naechte,
              jahr: laengste.vacation.startdatum.slice(0, 4),
            })}
          />
        ) : null}
      </dl>
    </section>
  )
}
