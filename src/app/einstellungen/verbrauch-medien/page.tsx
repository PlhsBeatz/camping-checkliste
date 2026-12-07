'use client'

import { useTranslations } from 'next-intl'
import { ConfigPageLayout } from '@/components/config-page-layout'
import { VerbrauchMedienManager } from '@/components/verbrauch/verbrauch-medien-manager'
import { FabMenuM3 } from '@/components/fab-menu-m3'
import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { VerbrauchMedium } from '@/lib/db/verbrauch'
import { fetchApiData } from '@/lib/api-query'
import { queryKeys } from '@/lib/query-keys'
import { VERBRAUCH_MEDIEN_KATALOG } from '@/lib/verbrauch-medien-katalog'
import { BookOpen, Plus } from 'lucide-react'
import { ListSkeleton } from '@/components/list-skeleton'

const EMPTY_MEDIEN: VerbrauchMedium[] = []

export default function VerbrauchMedienPage() {
  const t = useTranslations('verbrauchMedien')
  const {
    data: medien = EMPTY_MEDIEN,
    isPending: loading,
    refetch,
  } = useQuery({
    queryKey: queryKeys.verbrauchMedien.list,
    queryFn: () => fetchApiData<VerbrauchMedium[]>('/api/verbrauch-medien'),
  })
  const load = async () => {
    await refetch()
  }
  const [fabMenuOpen, setFabMenuOpen] = useState(false)
  const [openCatalogTrigger, setOpenCatalogTrigger] = useState(false)
  const [openCreateTrigger, setOpenCreateTrigger] = useState(false)


  const canActivateFromCatalog = useMemo(() => {
    const configured = new Set(medien.map((m) => m.schluessel))
    return VERBRAUCH_MEDIEN_KATALOG.some((k) => !configured.has(k.schluessel))
  }, [medien])

  return (
    <ConfigPageLayout
      afterContent={
        <FabMenuM3
          open={fabMenuOpen}
          onOpenChange={setFabMenuOpen}
          ariaLabel={t('fabAria')}
          actions={[
            {
              id: 'catalog',
              label: t('fabKatalog'),
              icon: <BookOpen className="h-[22px] w-[22px]" strokeWidth={2} aria-hidden />,
              onSelect: () => setOpenCatalogTrigger(true),
              disabled: !canActivateFromCatalog,
              disabledHint: t('fabKatalogDisabled'),
            },
            {
              id: 'custom',
              label: t('custom.title'),
              icon: <Plus className="h-[22px] w-[22px]" strokeWidth={2.5} aria-hidden />,
              onSelect: () => setOpenCreateTrigger(true),
            },
          ]}
        />
      }
    >
      {loading ? (
        <ListSkeleton label={t('loading')} />
      ) : (
        <VerbrauchMedienManager
          medien={medien}
          onRefresh={load}
          openCatalogTrigger={openCatalogTrigger}
          onOpenCatalogConsumed={() => setOpenCatalogTrigger(false)}
          openCreateTrigger={openCreateTrigger}
          onOpenCreateConsumed={() => setOpenCreateTrigger(false)}
        />
      )}
    </ConfigPageLayout>
  )
}
