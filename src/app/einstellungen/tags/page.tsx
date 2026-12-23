'use client'

import { useTranslations } from 'next-intl'
import { ListSkeleton } from '@/components/list-skeleton'
import { ConfigPageLayout } from '@/components/config-page-layout'
import { TagManager } from '@/components/tag-manager'
import { useTagKategorienQuery, useTagsQuery } from '@/hooks/use-stammdaten-queries'

export default function TagsPage() {
  const tc = useTranslations('common')
  const tagsQuery = useTagsQuery()
  const kategorienQuery = useTagKategorienQuery()

  const handleRefresh = async () => {
    await Promise.all([tagsQuery.refetch(), kategorienQuery.refetch()])
  }

  return (
    <ConfigPageLayout>
      {kategorienQuery.isLoading || tagsQuery.isLoading ? (
        <ListSkeleton label={tc('laedt')} />
      ) : (
        <TagManager
          tagKategorien={kategorienQuery.data}
          tags={tagsQuery.data}
          onRefresh={handleRefresh}
        />
      )}
    </ConfigPageLayout>
  )
}
