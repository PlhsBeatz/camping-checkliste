'use client'

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { ConfigPageLayout } from '@/components/config-page-layout'
import { TravelersManager } from '@/components/travelers-manager'
import { FabMenuM3 } from '@/components/fab-menu-m3'
import { UserPlus, UsersRound } from 'lucide-react'
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Mitreisender, MitreisendenGruppe } from '@/lib/db/types'
import type { ApiResponse } from '@/lib/api-types'
import { getCachedMitreisende, getCachedMitreisendenGruppen } from '@/lib/offline-sync'
import { cacheMitreisende, cacheMitreisendenGruppen } from '@/lib/offline-db'
import { queryKeys } from '@/lib/query-keys'

const EMPTY_MITREISENDE: Mitreisender[] = []
const EMPTY_GRUPPEN: MitreisendenGruppe[] = []

/** Personen + Haushalte in einem Request; offline/Fehler aus IndexedDB. */
async function loadMitreisendeMitGruppen(): Promise<{
  mitreisende: Mitreisender[]
  gruppen: MitreisendenGruppe[]
}> {
  try {
    const res = await fetch('/api/mitreisende?includeGroups=1')
    const data = (await res.json()) as ApiResponse<Mitreisender[]> & {
      gruppen?: MitreisendenGruppe[]
    }
    if (res.ok && data.success && data.data) {
      const gruppen = data.gruppen ?? []
      await Promise.all([
        cacheMitreisende(data.data),
        data.gruppen ? cacheMitreisendenGruppen(data.gruppen) : Promise.resolve(),
      ]).catch((e) => console.warn('Mitreisende-Cache fehlgeschlagen:', e))
      return { mitreisende: data.data, gruppen }
    }
  } catch (error) {
    console.error('Failed to fetch mitreisende:', error)
  }
  const [mitreisende, gruppen] = await Promise.all([
    getCachedMitreisende(),
    getCachedMitreisendenGruppen(),
  ])
  if (mitreisende.length === 0 && gruppen.length === 0) {
    throw new Error('Mitreisende konnten nicht geladen werden')
  }
  return { mitreisende, gruppen }
}

export default function MitreisendePage() {
  const [fabMenuOpen, setFabMenuOpen] = useState(false)
  const [openNewTravelerTrigger, setOpenNewTravelerTrigger] = useState(false)
  const [openNewGroupTrigger, setOpenNewGroupTrigger] = useState(false)

  const { data, refetch } = useQuery({
    queryKey: queryKeys.mitreisende.withGruppen,
    queryFn: loadMitreisendeMitGruppen,
  })
  const allMitreisende = data?.mitreisende ?? EMPTY_MITREISENDE
  const gruppen = data?.gruppen ?? EMPTY_GRUPPEN

  const handleRefresh = async () => {
    await refetch()
  }

  return (
    <ConfigPageLayout
      afterContent={
        <FabMenuM3
          open={fabMenuOpen}
          onOpenChange={setFabMenuOpen}
          ariaLabel="Neue Person oder neuer Haushalt"
          actions={[
            {
              id: 'person',
              label: 'Neue Person',
              icon: <UserPlus className="h-[22px] w-[22px]" strokeWidth={2} aria-hidden />,
              onSelect: () => setOpenNewTravelerTrigger(true),
            },
            {
              id: 'group',
              label: 'Neuer Haushalt',
              icon: <UsersRound className="h-[22px] w-[22px]" strokeWidth={2} aria-hidden />,
              onSelect: () => setOpenNewGroupTrigger(true),
            },
          ]}
        />
      }
    >
      <Card>
        <CardHeader>
          <CardTitle>Personen-Verwaltung</CardTitle>
          <CardDescription>
            Erstellen und verwalten Sie Personen und Haushalte für Ihre Urlaube
          </CardDescription>
        </CardHeader>
        <CardContent>
          <TravelersManager
            travelers={allMitreisende}
            gruppen={gruppen}
            onRefresh={handleRefresh}
            openNewTravelerTrigger={openNewTravelerTrigger}
            onOpenNewTravelerConsumed={() => setOpenNewTravelerTrigger(false)}
            openNewGroupTrigger={openNewGroupTrigger}
            onOpenNewGroupConsumed={() => setOpenNewGroupTrigger(false)}
          />
        </CardContent>
      </Card>
    </ConfigPageLayout>
  )
}
