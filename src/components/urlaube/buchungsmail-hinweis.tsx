'use client'

import { MailPlus } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'

/** Auffälliger Hinweis über der Liste, solange Buchungsmails auf Zuordnung warten. */
export function BuchungsmailHinweis({ anzahl, onPruefen }: { anzahl: number; onPruefen: () => void }) {
  const t = useTranslations('urlaube.liste')
  return (
    <section
      aria-labelledby="buchungsmails-titel"
      className="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-xl border border-accent-orange bg-card p-4 shadow-sm"
    >
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-brand-orange/15 text-accent-orange">
        <MailPlus className="h-5 w-5" aria-hidden />
      </span>
      <div className="min-w-0 flex-1 basis-48">
        <h2 id="buchungsmails-titel" className="text-[15px] font-semibold leading-5">
          {t('buchungsmails', { anzahl })}
        </h2>
        <p className="text-[13px] text-muted-foreground">{t('buchungsmailsText')}</p>
      </div>
      <Button type="button" className="h-11 w-full sm:w-auto" onClick={onPruefen}>
        {t('buchungsmailsPruefen')}
      </Button>
    </section>
  )
}
