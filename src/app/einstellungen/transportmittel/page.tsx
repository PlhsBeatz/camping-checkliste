'use client'

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { ConfigPageLayout } from '@/components/config-page-layout'
import { TransportmittelManager } from '@/components/transportmittel-manager'
import { useTransportVehiclesQuery } from '@/hooks/use-stammdaten-queries'

export default function TransportmittelPage() {
  const { data: vehicles, refetch } = useTransportVehiclesQuery()

  const handleRefresh = async () => {
    await refetch()
  }

  return (
    <ConfigPageLayout>
      <Card>
        <CardHeader>
          <CardTitle>Transportmittel-Verwaltung</CardTitle>
          <CardDescription>
            Erstellen und verwalten Sie Ihre Transportmittel (Wohnwagen, Auto etc.) für die
            Gewichtsberechnung
          </CardDescription>
        </CardHeader>
        <CardContent>
          <TransportmittelManager vehicles={vehicles} onRefresh={handleRefresh} />
        </CardContent>
      </Card>
    </ConfigPageLayout>
  )
}
