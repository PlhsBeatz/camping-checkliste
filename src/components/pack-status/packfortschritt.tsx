import { useTranslations } from 'next-intl'
import type { PackStatusProgressHauptkategorie } from '@/lib/db/pack-status'
import { Progress } from '@/components/ui/progress'

/** Packfortschritt gesamt und je Hauptkategorie – am PC in der Randspalte */
export function Packfortschritt({ items }: { items: PackStatusProgressHauptkategorie[] }) {
  const t = useTranslations('packStatus.progress')
  const summe = (feld: 'gepackt' | 'gesamt') => items.reduce((s, i) => s + i[feld], 0)

  return (
    <section
      aria-label={t('titel')}
      className="space-y-4 rounded-xl border border-subtle bg-card p-4 shadow-sm"
    >
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-base font-bold text-brand-heading">{t('titel')}</h2>
        {items.length > 0 && (
          <span className="text-[13px] tabular-nums text-muted-foreground">
            {t('wert', { gepackt: summe('gepackt'), gesamt: summe('gesamt') })}
          </span>
        )}
      </div>
      {items.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('leer')}</p>
      ) : (
        <ul className="space-y-3.5">
          {items.map((item) => (
            <li key={item.hauptkategorie}>
              <div className="mb-1.5 flex items-baseline justify-between gap-3 text-sm">
                <span className="min-w-0 truncate font-medium">{item.hauptkategorie}</span>
                <span className="shrink-0 text-[13px] tabular-nums text-muted-foreground">
                  {t('wert', { gepackt: item.gepackt, gesamt: item.gesamt })}
                </span>
              </div>
              <Progress
                value={item.prozent}
                className="h-1.5"
                aria-label={t('balken', { kategorie: item.hauptkategorie })}
              />
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
