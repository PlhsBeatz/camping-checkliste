'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { CalendarDays, ChevronRight, ClipboardList, Home, Scale, SlidersHorizontal, Users, X, type LucideIcon } from 'lucide-react'
import { useAuth } from '@/components/auth-provider'
import { BrandIconWell } from '@/components/brand-icon-well'
import { Button } from '@/components/ui/button'
import { fetchApiData } from '@/lib/api-query'
import type { EinrichtungHinweise, Extra } from '@/lib/einrichtung'
import { formatList } from '@/lib/i18n/format'

const ICON: Record<Extra, LucideIcon> = {
  heimatadresse: Home,
  funktionen: SlidersHorizontal,
  mitpacker: Users,
  urlaub: CalendarDays,
}

function Zeile({ icon: Icon, href, titel, text }: { icon: LucideIcon; href: string; titel: string; text: string }) {
  return (
    <Link
      href={href}
      prefetch={false}
      className="flex min-h-14 min-w-0 flex-1 items-center gap-3 rounded-lg px-2 py-2 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <BrandIconWell>
        <Icon className="h-[18px] w-[18px]" />
      </BrandIconWell>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold leading-snug text-brand-heading">{titel}</span>
        <span className="block text-[13px] text-muted-foreground">{text}</span>
      </span>
      <ChevronRight aria-hidden className="h-4 w-4 shrink-0 text-muted-foreground" />
    </Link>
  )
}

/** Weg zurück in den Assistenten nach „Später weitermachen“ – sonst käme er erst in einem neuen Tab wieder */
export function EinrichtungFortsetzen() {
  const t = useTranslations('heute.einrichtung')
  return (
    <div className="rounded-xl border border-subtle bg-card p-2 shadow-sm">
      <Zeile icon={ClipboardList} href="/einrichtung" titel={t('fortsetzen')} text={t('fortsetzenText')} />
    </div>
  )
}

/** Offene Extras der Einrichtung und Erinnerung an geschätzte Fahrzeuggewichte (docs/konzept-onboarding.md) */
export function EinrichtungKarte({
  hinweise,
  onChange,
}: {
  hinweise: EinrichtungHinweise
  onChange: (neu: EinrichtungHinweise | null) => void
}) {
  const t = useTranslations('heute.einrichtung')
  const { canAccessConfig } = useAuth()
  const [busy, setBusy] = useState(false)
  const [fehler, setFehler] = useState(false)
  const { extras, geschaetzt } = hinweise
  const punkte = extras.length + (geschaetzt.length > 0 ? 1 : 0)

  const erledige = async (aktion: 'ausblenden' | 'gewichteBestaetigen', rest: EinrichtungHinweise) => {
    setBusy(true)
    setFehler(false)
    try {
      await fetchApiData('/api/onboarding/extras', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ aktion }),
      })
      onChange(rest.extras.length > 0 || rest.geschaetzt.length > 0 ? rest : null)
    } catch {
      setFehler(true)
    } finally {
      setBusy(false)
    }
  }

  return (
    <section aria-labelledby="heute-einrichtung" className="rounded-xl border border-subtle bg-card p-2 shadow-sm">
      <div className="flex items-start gap-2 pl-2 pt-1">
        <div className="min-w-0 flex-1">
          <h2 id="heute-einrichtung" className="text-base font-bold text-brand-heading">
            {extras.length > 0 ? t('titel', { anzahl: punkte }) : t('titelGewichte')}
          </h2>
          <p className="text-[13px] text-muted-foreground">{extras.length > 0 ? t('text') : t('textGewichte')}</p>
        </div>
        {extras.length > 0 && (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            disabled={busy}
            className="shrink-0 text-muted-foreground"
            aria-label={t('ausblenden')}
            title={t('ausblenden')}
            onClick={() => void erledige('ausblenden', { extras: [], geschaetzt })}
          >
            <X aria-hidden className="h-4 w-4" />
          </Button>
        )}
      </div>
      <ul className="mt-1 divide-y divide-border">
        {extras.map((extra) => (
          <li key={extra} className="flex">
            <Zeile
              icon={ICON[extra]}
              // Der Assistent ist nur für Admins; alle anderen tragen ihre Adresse in den Einstellungen ein
              href={canAccessConfig ? `/einrichtung?extra=${extra}` : '/einstellungen/standort'}
              titel={t(extra)}
              text={t(`${extra}Text`)}
            />
          </li>
        ))}
        {geschaetzt.length > 0 && (
          <li className="flex items-center gap-1">
            <Zeile
              icon={Scale}
              href="/einstellungen/transportmittel"
              titel={t('gewichte')}
              text={t('gewichteText', { fahrzeuge: formatList(geschaetzt) })}
            />
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={busy}
              className="shrink-0 px-2 text-muted-foreground"
              title={t('passtSoText')}
              onClick={() => void erledige('gewichteBestaetigen', { extras, geschaetzt: [] })}
            >
              {t('passtSo')}
            </Button>
          </li>
        )}
      </ul>
      {fehler && (
        <p role="alert" className="px-2 pb-1 text-sm text-destructive-text">
          {t('fehler')}
        </p>
      )}
    </section>
  )
}
