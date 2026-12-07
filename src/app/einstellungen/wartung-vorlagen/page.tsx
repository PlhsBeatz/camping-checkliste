'use client'

import { useTranslations } from 'next-intl'
import { ConfigPageLayout } from '@/components/config-page-layout'
import { FaelligkeitVorlagenManager } from '@/components/faelligkeit-vorlagen-manager'
import { useQuery } from '@tanstack/react-query'
import type { FaelligkeitVorlage } from '@/lib/db/wartung'
import { fetchApiData } from '@/lib/api-query'
import { queryKeys } from '@/lib/query-keys'
import { ListSkeleton } from '@/components/list-skeleton'

const EMPTY_VORLAGEN: FaelligkeitVorlage[] = []

export default function WartungVorlagenPage() {
  const t = useTranslations('wartungVorlagen')
  const {
    data: vorlagen = EMPTY_VORLAGEN,
    isPending: loading,
    refetch,
  } = useQuery({
    queryKey: queryKeys.faelligkeitVorlagen.list,
    queryFn: () => fetchApiData<FaelligkeitVorlage[]>('/api/faelligkeit-vorlagen'),
  })

  return (
    <ConfigPageLayout>
      {loading ? (
        <ListSkeleton label={t('loading')} />
      ) : (
        <FaelligkeitVorlagenManager
          vorlagen={vorlagen}
          onRefresh={async () => {
            await refetch()
          }}
        />
      )}
    </ConfigPageLayout>
  )
}
