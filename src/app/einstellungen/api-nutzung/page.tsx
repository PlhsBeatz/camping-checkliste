'use client'

import { useMemo, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { ConfigPageLayout } from '@/components/config-page-layout'
import { useAuth } from '@/components/auth-provider'
import { ListSkeleton } from '@/components/list-skeleton'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { fetchApiData } from '@/lib/api-query'
import { queryKeys } from '@/lib/query-keys'
import { formatCurrency, formatDate, formatNumber } from '@/lib/i18n/format'
import type { ApiNutzungZeile } from '@/lib/db/api-nutzung'

const EMPTY: ApiNutzungZeile[] = []

/** Millionstel USD → Anzeige mit bis zu 4 Nachkommastellen */
function kostenText(mikro: number): string {
  return formatCurrency(mikro / 1_000_000, 'USD', { minimumFractionDigits: 2, maximumFractionDigits: 4 })
}

function monatText(monat: string): string {
  return formatDate(new Date(`${monat}-01T00:00:00Z`), { month: 'long', year: 'numeric', timeZone: 'UTC' })
}

/** Nutzung von Google- und OpenRouter-APIs (#352) – nur Inhaber */
export default function ApiNutzungPage() {
  const t = useTranslations('apiNutzung')
  const { canAccessSystemAdmin, loading: authLoading } = useAuth()
  const { data = EMPTY, isPending, isError } = useQuery({
    queryKey: queryKeys.apiNutzung.list,
    queryFn: () => fetchApiData<ApiNutzungZeile[]>('/api/api-nutzung'),
    enabled: canAccessSystemAdmin,
  })

  const monate = useMemo(() => {
    const map = new Map<string, ApiNutzungZeile[]>()
    for (const z of data) map.set(z.monat, [...(map.get(z.monat) ?? []), z])
    return [...map.entries()]
  }, [data])

  const tc = useTranslations('common')
  const modulText = (modul: string) => {
    const key = `modul.${modul}` as 'modul.platzplan'
    return t.has(key) ? t(key) : modul
  }

  let inhalt: ReactNode
  if (authLoading || (canAccessSystemAdmin && isPending)) {
    inhalt = <ListSkeleton rows={3} label={t('loading')} />
  } else if (!canAccessSystemAdmin) {
    inhalt = <p className="text-sm text-muted-foreground">{t('noPermission')}</p>
  } else if (isError) {
    inhalt = <p className="text-sm text-destructive">{t('loadFailed')}</p>
  } else if (monate.length === 0) {
    inhalt = <p className="text-sm text-muted-foreground">{t('empty')}</p>
  } else {
    inhalt = monate.map(([monat, zeilen]) => {
      const summe = zeilen.reduce((acc, z) => acc + z.kosten_mikro_usd, 0)
      return (
        <Card key={monat}>
          <CardHeader className="flex flex-row items-baseline justify-between gap-2 space-y-0">
            <CardTitle className="text-base">{monatText(monat)}</CardTitle>
            <span className="text-sm text-muted-foreground">{t('monthTotal', { kosten: kostenText(summe) })}</span>
          </CardHeader>
          <CardContent className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-muted-foreground">
                <tr className="border-b border-subtle">
                  <th className="py-2 pr-3 font-medium">{t('anbieterLabel')}</th>
                  <th className="py-2 pr-3 font-medium">{t('modulLabel')}</th>
                  <th className="py-2 pr-3 font-medium text-right">{t('aufrufe')}</th>
                  <th className="py-2 pr-3 font-medium text-right">{t('tokens')}</th>
                  <th className="py-2 font-medium text-right">{t('kosten')}</th>
                </tr>
              </thead>
              <tbody>
                {zeilen.map((z) => (
                  <tr key={`${z.anbieter}-${z.modul}`} className="border-b border-subtle last:border-0">
                    <td className="py-2 pr-3">{t(`anbieter.${z.anbieter}`)}</td>
                    <td className="py-2 pr-3">{modulText(z.modul)}</td>
                    <td className="py-2 pr-3 text-right tabular-nums">{formatNumber(z.aufrufe)}</td>
                    <td className="py-2 pr-3 text-right tabular-nums">
                      {z.anbieter === 'openrouter'
                        ? t('tokensValue', { ein: formatNumber(z.tokens_ein), aus: formatNumber(z.tokens_aus) })
                        : tc('emptyValue')}
                    </td>
                    <td className="py-2 text-right tabular-nums">
                      {z.anbieter === 'openrouter' ? kostenText(z.kosten_mikro_usd) : tc('emptyValue')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>
      )
    })
  }

  return (
    <ConfigPageLayout>
      <div className="space-y-4">
        <p className="max-w-2xl text-sm text-muted-foreground">{t('intro')}</p>
        {inhalt}
      </div>
    </ConfigPageLayout>
  )
}
