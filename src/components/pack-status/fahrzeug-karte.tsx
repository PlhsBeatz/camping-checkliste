import { useTranslations } from 'next-intl'
import { AlertTriangle } from 'lucide-react'
import { ReserveZahl } from '@/components/pack-status/reserve-zahl'
import type { PackStatusTransportOverview } from '@/lib/db/pack-status'
import { formatNumber } from '@/lib/i18n/format'
import { cn, formatWeight } from '@/lib/utils'

/**
 * Gewicht eines Transportmittels: Die Reserve ist die auffälligste Zahl, der Balken zeigt,
 * woraus sich das Gewicht zusammensetzt (hell = noch frei).
 */
export function FahrzeugKarte({
  data,
  ohneGewicht = 0,
  fremd = false,
}: {
  data: PackStatusTransportOverview
  /** Einträge dieses Transportmittels ohne Gewicht – die Reserve ist dann eher zu hoch */
  ohneGewicht?: number
  /** Die Daten kamen zuletzt durch die Änderung eines anderen Geräts */
  fremd?: boolean
}) {
  const t = useTranslations('packStatus.transport')
  const { zuladung, reserve, stuetzlastLimit } = data
  const istAnbau = data.fahrzeugtyp === 'dachbox' || data.fahrzeugtyp === 'hecktraeger'
  const ueberladen = reserve < 0
  const reserveProzent = zuladung > 0 ? (reserve / zuladung) * 100 : 0
  const gering = !ueberladen && reserveProzent < 10
  const reserveFarbe = ueberladen ? 'text-destructive' : gering ? 'text-accent-orange' : 'text-brand-heading'

  const teile = [
    { key: 'festInstalliert', kg: data.festInstalliert, farbe: 'bg-amber-300' },
    { key: 'beladung', kg: data.beladung, farbe: 'bg-brand-band' },
    { key: 'personen', kg: istAnbau ? 0 : (data.personenGewicht ?? 0), farbe: 'bg-accent-orange' },
    { key: 'anbauten', kg: istAnbau ? 0 : (data.anbautenGewicht ?? 0), farbe: 'bg-violet-400' },
  ] as const
  const sichtbar = teile.filter((teil) => teil.kg > 0)

  return (
    <section
      aria-label={data.transportName}
      className="relative flex flex-col gap-3.5 rounded-xl border border-subtle bg-card p-4 shadow-sm"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="font-bold text-brand-heading">{data.transportName}</h3>
          <p className="text-[13px] text-muted-foreground">
            {t(istAnbau ? 'traglastWert' : 'zuladungWert', { weight: formatWeight(zuladung, 0) })}
          </p>
          {data.traegerHinweis && <p className="text-[13px] text-muted-foreground">{data.traegerHinweis}</p>}
        </div>
        <div className="shrink-0 text-right">
          <ReserveZahl kg={reserve} fremd={fremd} className={reserveFarbe} />
          <p className="text-[13px] text-muted-foreground">{t('reserve')}</p>
        </div>
      </div>

      {/* Die Werte stehen darunter als Text, der Balken ist nur die Veranschaulichung */}
      <div aria-hidden className="flex h-3.5 gap-0.5 overflow-hidden rounded-full">
        {sichtbar.map((teil) => (
          <span key={teil.key} className={teil.farbe} style={{ flex: `${teil.kg} 1 0` }} />
        ))}
        {(reserve > 0 || sichtbar.length === 0) && (
          <span className="bg-primary/20 dark:bg-white/15" style={{ flex: `${Math.max(reserve, 1)} 1 0` }} />
        )}
      </div>

      {sichtbar.length > 0 && (
        <dl className="grid grid-cols-[repeat(auto-fill,minmax(9.25rem,1fr))] gap-x-5 gap-y-1.5 text-[13px]">
          {sichtbar.map((teil) => (
            <div key={teil.key} className="flex min-w-0 items-center gap-2">
              <span aria-hidden className={cn('h-2.5 w-2.5 shrink-0 rounded-full', teil.farbe)} />
              <dt className="min-w-0 flex-1 truncate text-muted-foreground">{t(teil.key)}</dt>
              <dd className="shrink-0 font-medium tabular-nums">{formatWeight(teil.kg, 0)}</dd>
            </div>
          ))}
        </dl>
      )}

      {(ueberladen || gering || data.anbauOhneTraeger) && (
        <div className="space-y-1 text-[13px]">
          {(ueberladen || gering) && (
            <p className={cn('flex items-center gap-1.5', reserveFarbe)}>
              <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden />
              {ueberladen
                ? t('ueberladung')
                : t('geringeReserve', { percent: formatNumber(reserveProzent, { maximumFractionDigits: 0 }) })}
            </p>
          )}
          {data.anbauOhneTraeger && (
            <p className="flex items-center gap-1.5 text-accent-orange">
              <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden />
              {t('keinTraeger')}
            </p>
          )}
        </div>
      )}

      {(ohneGewicht > 0 || (stuetzlastLimit != null && stuetzlastLimit > 0)) && (
        <div className="space-y-1 text-xs text-muted-foreground">
          {stuetzlastLimit != null && stuetzlastLimit > 0 && (
            <p>{t('stuetzlastLimit', { weight: formatWeight(stuetzlastLimit, 0) })}</p>
          )}
          {ohneGewicht > 0 && <p>{t('ohneGewichtHinweis', { count: ohneGewicht })}</p>}
        </div>
      )}
    </section>
  )
}
