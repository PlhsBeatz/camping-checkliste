'use client'

import { useTranslations } from 'next-intl'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { ConfigPageLayout } from '@/components/config-page-layout'
import { ListSkeleton } from '@/components/list-skeleton'
import { TransportmittelManager } from '@/components/transportmittel-manager'
import { useTransportVehiclesQuery } from '@/hooks/use-stammdaten-queries'

export default function TransportmittelPage() {
  const t = useTranslations('transportmittel')
  const tc = useTranslations('common')
  const { data: vehicles, isLoading, refetch } = useTransportVehiclesQuery()

  const handleRefresh = async () => {
    await refetch()
  }

  return (
    <ConfigPageLayout>
      <Card>
        <CardHeader>
          <CardTitle>{t('pageTitle')}</CardTitle>
          <CardDescription>{t('pageDescription')}</CardDescription>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <ListSkeleton rows={3} thumb label={tc('laedt')} />
          ) : (
            <TransportmittelManager vehicles={vehicles} onRefresh={handleRefresh} />
          )}
        </CardContent>
      </Card>
    </ConfigPageLayout>
  )
}
