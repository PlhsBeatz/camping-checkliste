'use client'

import { ConfigPageLayout } from '@/components/config-page-layout'
import { TagManager } from '@/components/tag-manager'
import { useTagKategorienQuery, useTagsQuery } from '@/hooks/use-stammdaten-queries'

export default function TagsPage() {
  const tagsQuery = useTagsQuery()
  const kategorienQuery = useTagKategorienQuery()

  const handleRefresh = async () => {
    await Promise.all([tagsQuery.refetch(), kategorienQuery.refetch()])
  }

  return (
    <ConfigPageLayout>
      <TagManager
        tagKategorien={kategorienQuery.data}
        tags={tagsQuery.data}
        onRefresh={handleRefresh}
      />
    </ConfigPageLayout>
  )
}
