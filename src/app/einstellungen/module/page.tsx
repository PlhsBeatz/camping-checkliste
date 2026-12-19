'use client'

import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { ConfigPageLayout } from '@/components/config-page-layout'
import { useAuth } from '@/components/auth-provider'
import { ListTile } from '@/components/list-tile'
import { ListSkeleton } from '@/components/list-skeleton'
import { Switch } from '@/components/ui/switch'
import { ApiQueryError, fetchApiData } from '@/lib/api-query'
import { queryKeys } from '@/lib/query-keys'
import { formatNumber } from '@/lib/i18n/format'
import { kostenMikroText } from '@/lib/kosten-anzeige'
import { canManageModule } from '@/lib/faehigkeiten'
import { MODUL_FREMD_API } from '@/lib/module'
import type { ModulStand } from '@/lib/db/module'

/** Module des Teams ein-/ausschalten (#255) – nur Inhaber */
export default function ModulePage() {
  const t = useTranslations('module')
  const tc = useTranslations('common')
  const { user, loading: authLoading, refetch } = useAuth()
  const darf = !!user && canManageModule({ role: user.role })
  const queryClient = useQueryClient()
  const [busy, setBusy] = useState<string | null>(null)
  const [fehler, setFehler] = useState<string | null>(null)
  const { data, isPending, isError } = useQuery({
    queryKey: queryKeys.module.list,
    queryFn: () => fetchApiData<ModulStand[]>('/api/module'),
    enabled: darf,
  })

  const schalten = async (m: ModulStand, aktiv: boolean) => {
    setBusy(m.modul)
    setFehler(null)
    try {
      await fetchApiData('/api/module', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ modul: m.modul, aktiv }),
      })
      queryClient.setQueryData<ModulStand[]>(queryKeys.module.list, (alt) =>
        alt?.map((x) => (x.modul === m.modul ? { ...x, aktiv, wirksam: aktiv && !x.gesperrt && x.verfuegbar } : x))
      )
      // Menü und Heute-Seite kennen die Module aus /api/auth/me
      await refetch()
    } catch (e) {
      setFehler(e instanceof ApiQueryError ? e.message : tc('saveFailed'))
    } finally {
      setBusy(null)
    }
  }

  let inhalt
  if (authLoading || (darf && isPending)) {
    inhalt = <ListSkeleton rows={6} label={t('title')} />
  } else if (!darf) {
    inhalt = <p className="text-sm text-muted-foreground">{t('ausHinweis')}</p>
  } else if (isError || !data) {
    inhalt = <p className="text-sm text-destructive">{tc('loadFailed')}</p>
  } else {
    inhalt = (
      <div className="space-y-2">
        {data.map((m) => {
          const fremd = MODUL_FREMD_API[m.modul]
          const sperrgrund = m.gesperrt ? t('gesperrt') : !m.verfuegbar ? t('nichtVerfuegbar') : null
          return (
            <ListTile key={m.modul} className="flex items-start justify-between gap-4">
              <div className="min-w-0 space-y-0.5">
                <label htmlFor={`modul-${m.modul}`} className="font-medium">
                  {t(`name.${m.modul}`)}
                </label>
                <p className="text-sm text-muted-foreground">{t(`beschreibung.${m.modul}`)}</p>
                {fremd && <p className="text-xs text-muted-foreground">{t('fremdApiHinweis')}</p>}
                {sperrgrund && <p className="text-xs text-destructive">{sperrgrund}</p>}
                {m.nutzung && (m.nutzung.aufrufe > 0 || m.kontingent?.aufrufe != null || m.kontingent?.kostenMikroUsd != null) && (
                  <p className="text-xs text-muted-foreground">
                    {t('kontingent', {
                      aufrufe: formatNumber(m.nutzung.aufrufe),
                      kosten: m.nutzung.kostenMikroUsd > 0 ? t('kontingentKosten', { betrag: kostenMikroText(m.nutzung.kostenMikroUsd) }) : '',
                    })}
                    {m.kontingent?.aufrufe != null || m.kontingent?.kostenMikroUsd != null
                      ? t('kontingentGrenze', {
                          grenze: [
                            m.kontingent?.aufrufe != null ? formatNumber(m.kontingent.aufrufe) : null,
                            m.kontingent?.kostenMikroUsd != null ? kostenMikroText(m.kontingent.kostenMikroUsd) : null,
                          ]
                            .filter(Boolean)
                            .join(' / '),
                        })
                      : ''}
                  </p>
                )}
              </div>
              <Switch
                id={`modul-${m.modul}`}
                checked={m.aktiv && !m.gesperrt}
                disabled={busy !== null || !!sperrgrund}
                onCheckedChange={(v) => void schalten(m, v)}
              />
            </ListTile>
          )
        })}
      </div>
    )
  }

  return (
    <ConfigPageLayout>
      <div className="space-y-4">
        <p className="max-w-2xl text-sm text-muted-foreground">{t('intro')}</p>
        {fehler && <p className="text-sm text-destructive">{fehler}</p>}
        {inhalt}
      </div>
    </ConfigPageLayout>
  )
}
