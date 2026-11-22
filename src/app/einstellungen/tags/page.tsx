'use client'

import { ConfigPageLayout } from '@/components/config-page-layout'
import { TagManager } from '@/components/tag-manager'
import { Tag, TagKategorie } from '@/lib/db/types'
import { getCachedTags, getCachedTagKategorien } from '@/lib/offline-sync'
import { cacheTags, cacheTagKategorien } from '@/lib/offline-db'
import { useOfflineApiQuery } from '@/hooks/use-offline-api-query'
import { queryKeys } from '@/lib/query-keys'

export default function TagsPage() {
  const tagsQuery = useOfflineApiQuery<Tag[]>({
    queryKey: queryKeys.tags.list,
    url: '/api/tags',
    cacheWrite: cacheTags,
    cacheRead: getCachedTags,
    empty: [],
  })
  const kategorienQuery = useOfflineApiQuery<TagKategorie[]>({
    queryKey: queryKeys.tagKategorien.list,
    url: '/api/tag-kategorien',
    cacheWrite: cacheTagKategorien,
    cacheRead: getCachedTagKategorien,
    empty: [],
  })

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
