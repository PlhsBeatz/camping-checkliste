'use client'

import { useMemo, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { useRouter } from 'next/navigation'
import { Bus, Caravan, Tent, type LucideIcon } from 'lucide-react'
import { toast } from 'sonner'
import { ResponsiveModal } from '@/components/ui/responsive-modal'
import { Button } from '@/components/ui/button'
import { useAuth } from '@/components/auth-provider'
import { ApiQueryError, fetchApiData } from '@/lib/api-query'
import { formatNumber } from '@/lib/i18n/format'
import { queryKeys } from '@/lib/query-keys'
import { cn } from '@/lib/utils'
import {
  DETAILGRADE,
  REISEARTEN,
  waehleStarterAusruestung,
  type Detailgrad,
  type Reiseart,
} from '@/lib/katalog/starter-katalog'

const ICON: Record<Reiseart, LucideIcon> = { wohnwagen: Caravan, wohnmobil: Bus, zelt: Tent }

function Auswahlkarte({
  aktiv,
  onClick,
  children,
}: {
  aktiv: boolean
  onClick: () => void
  children: React.ReactNode
}) {
  return (
    <button
      type="button"
      aria-pressed={aktiv}
      onClick={onClick}
      className={cn(
        'flex flex-1 flex-col items-center gap-1 rounded-xl border px-3 py-3 text-sm transition-colors',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        aktiv ? 'border-primary bg-brand-muted font-medium' : 'border-subtle hover:bg-muted'
      )}
    >
      {children}
    </button>
  )
}

/**
 * Onboarding (#256): Reiseart und Detailgrad wählen, Starter-Ausrüstung übernehmen oder überspringen.
 * Erscheint einmal je Team für alle, die Stammdaten pflegen dürfen (`onboarding_offen` aus /api/auth/me).
 */
export function OnboardingDialog() {
  const t = useTranslations('onboarding')
  const { user, refetch } = useAuth()
  const router = useRouter()
  const queryClient = useQueryClient()
  const [geschlossen, setGeschlossen] = useState(false)
  const [reiseart, setReiseart] = useState<Reiseart>('wohnwagen')
  const [grad, setGrad] = useState<Detailgrad>('mittel')
  const [busy, setBusy] = useState(false)

  const anzahl = useMemo(
    () => Object.fromEntries(DETAILGRADE.map((g) => [g, waehleStarterAusruestung(reiseart, g).length])) as Record<Detailgrad, number>,
    [reiseart]
  )

  const senden = async (body: object) => {
    setBusy(true)
    try {
      const { angelegt } = await fetchApiData<{ angelegt: number }>('/api/onboarding', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      setGeschlossen(true)
      await refetch()
      return angelegt
    } catch (e) {
      toast.error(e instanceof ApiQueryError ? e.message : t('fehler'))
      return null
    } finally {
      setBusy(false)
    }
  }

  const importieren = async () => {
    const angelegt = await senden({ aktion: 'importieren', reiseart, detailgrad: grad })
    if (angelegt === null) return
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: queryKeys.equipment.list }),
      queryClient.invalidateQueries({ queryKey: queryKeys.categories.list }),
      queryClient.invalidateQueries({ queryKey: queryKeys.mainCategories.list }),
    ])
    toast.success(t('erfolg', { anzahl: formatNumber(angelegt) }))
    router.push('/ausruestung')
  }

  if (!user?.onboarding_offen || geschlossen) return null

  return (
    <ResponsiveModal
      open
      onOpenChange={(o) => {
        // Schließen ohne Wahl blendet nur für diese Sitzung aus – beim nächsten Start erneut angeboten
        if (!o) setGeschlossen(true)
      }}
      title={t('titel')}
      description={t('beschreibung')}
    >
      <div className="space-y-5">
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">{t('reiseartFrage')}</legend>
          <div className="flex gap-2">
            {REISEARTEN.map((r) => {
              const Icon = ICON[r]
              return (
                <Auswahlkarte key={r} aktiv={reiseart === r} onClick={() => setReiseart(r)}>
                  <Icon className="h-6 w-6 text-brand-heading" aria-hidden />
                  {t(`reiseart.${r}`)}
                </Auswahlkarte>
              )
            })}
          </div>
        </fieldset>
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">{t('detailgradFrage')}</legend>
          <div className="flex gap-2">
            {DETAILGRADE.map((g) => (
              <Auswahlkarte key={g} aktiv={grad === g} onClick={() => setGrad(g)}>
                {t(`detailgrad.${g}`)}
                <span className="text-xs text-muted-foreground">{t('anzahl', { anzahl: anzahl[g] })}</span>
              </Auswahlkarte>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">{t(`detailgradHinweis.${grad}`)}</p>
        </fieldset>
        <p className="text-xs text-muted-foreground">{t('kopieHinweis')}</p>
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="ghost" disabled={busy} onClick={() => void senden({ aktion: 'ueberspringen' })}>
            {t('ueberspringen')}
          </Button>
          <Button disabled={busy} onClick={() => void importieren()}>
            {busy ? t('wirdUebernommen') : t('uebernehmen')}
          </Button>
        </div>
      </div>
    </ResponsiveModal>
  )
}
