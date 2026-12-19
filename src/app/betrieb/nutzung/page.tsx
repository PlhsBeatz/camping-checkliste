'use client'

import { useQuery } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { BetriebShell } from '@/components/betrieb/betrieb-shell'
import { PageHeader } from '@/components/page-header'
import { ListSkeleton } from '@/components/list-skeleton'
import { Card, CardContent } from '@/components/ui/card'
import { fetchApiData } from '@/lib/api-query'
import type { BetriebNutzungZeile } from '@/lib/betrieb/nutzung'
import { formatDate, formatNumber } from '@/lib/i18n/format'
import { kostenMikroText } from '@/lib/kosten-anzeige'
import { queryKeys } from '@/lib/query-keys'
import { cn } from '@/lib/utils'

function NutzungInhalt() {
  const t = useTranslations('betrieb')
  const tm = useTranslations('module')
  const { data, isPending, isError } = useQuery({
    queryKey: queryKeys.betrieb.nutzung,
    queryFn: () => fetchApiData<{ monat: string; zeilen: BetriebNutzungZeile[] }>('/api/betrieb/nutzung'),
  })
  const monat = data ? formatDate(new Date(`${data.monat}-01T00:00:00Z`), { month: 'long', year: 'numeric', timeZone: 'UTC' }) : ''

  return (
    <>
      <PageHeader title={t('navNutzung')} subtitle={monat ? `${t('nutzungSubtitle')} · ${monat}` : t('nutzungSubtitle')} />
      {isPending ? (
        <ListSkeleton label={t('navNutzung')} />
      ) : isError ? (
        <p className="text-sm text-destructive">{t('loadFailed')}</p>
      ) : data.zeilen.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('nutzungLeer')}</p>
      ) : (
        <Card>
          <CardContent className="overflow-x-auto pt-6">
            <table className="w-full text-sm">
              <thead className="text-left text-muted-foreground">
                <tr className="border-b border-subtle">
                  <th className="py-2 pr-3 font-medium">{t('nutzungTeam')}</th>
                  <th className="py-2 pr-3 font-medium">{t('nutzungModul')}</th>
                  <th className="py-2 pr-3 text-right font-medium">{t('nutzungAufrufe')}</th>
                  <th className="py-2 pr-3 text-right font-medium">{t('nutzungKosten')}</th>
                  <th className="py-2 text-right font-medium">{t('nutzungGrenze')}</th>
                </tr>
              </thead>
              <tbody>
                {data.zeilen.map((z) => {
                  const erschoepft =
                    (z.limitAufrufe !== null && z.aufrufe >= z.limitAufrufe) ||
                    (z.limitKostenMikroUsd !== null && z.kostenMikroUsd >= z.limitKostenMikroUsd)
                  const grenze = [
                    z.limitAufrufe !== null ? formatNumber(z.limitAufrufe) : null,
                    z.limitKostenMikroUsd !== null ? kostenMikroText(z.limitKostenMikroUsd) : null,
                  ]
                    .filter(Boolean)
                    .join(' / ')
                  return (
                    <tr key={`${z.mandantId}-${z.modul}`} className="border-b border-subtle last:border-0">
                      <td className="py-2 pr-3">{z.name}</td>
                      <td className="py-2 pr-3">{tm(`name.${z.modul}`)}</td>
                      <td className="py-2 pr-3 text-right tabular-nums">{formatNumber(z.aufrufe)}</td>
                      <td className="py-2 pr-3 text-right tabular-nums">{kostenMikroText(z.kostenMikroUsd)}</td>
                      <td className={cn('py-2 text-right tabular-nums', erschoepft && 'font-medium text-destructive')}>
                        {grenze || t('ohneGrenze')}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </CardContent>
        </Card>
      )}
    </>
  )
}

export default function BetriebNutzungPage() {
  return (
    <BetriebShell>
      <NutzungInhalt />
    </BetriebShell>
  )
}
