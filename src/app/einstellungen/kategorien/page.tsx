'use client'

import { useTranslations } from 'next-intl'
import { CategoryManager } from '@/components/category-manager'
import { ConfigPageLayout } from '@/components/config-page-layout'
import { ListSkeleton } from '@/components/list-skeleton'
import { FabMenuM3 } from '@/components/fab-menu-m3'
import { FolderPlus, Layers } from 'lucide-react'
import { useState } from 'react'
import {
  useCategoriesQuery,
  useMainCategoriesQuery,
  useTransportVehiclesQuery,
} from '@/hooks/use-stammdaten-queries'

export default function KategorienPage() {
  const t = useTranslations('kategorien')
  const tc = useTranslations('common')
  const categoriesQuery = useCategoriesQuery()
  const mainCategoriesQuery = useMainCategoriesQuery()
  const transportQuery = useTransportVehiclesQuery()
  const categories = categoriesQuery.data
  const mainCategories = mainCategoriesQuery.data
  const transportVehicles = transportQuery.data
  const [fabMenuOpen, setFabMenuOpen] = useState(false)
  const [openNewMainCategoryTrigger, setOpenNewMainCategoryTrigger] = useState(false)
  const [openNewCategoryTrigger, setOpenNewCategoryTrigger] = useState(false)

  const handleRefresh = async () => {
    await Promise.all([
      categoriesQuery.refetch(),
      mainCategoriesQuery.refetch(),
      transportQuery.refetch(),
    ])
  }

  const canCreateSubcategory = mainCategories.length > 0

  return (
    <ConfigPageLayout
      afterContent={
        <FabMenuM3
          open={fabMenuOpen}
          onOpenChange={setFabMenuOpen}
          ariaLabel={t('fabAria')}
          actions={[
            {
              id: 'subcategory',
              label: t('fabCategory'),
              icon: <FolderPlus className="h-[22px] w-[22px]" strokeWidth={2} aria-hidden />,
              onSelect: () => setOpenNewCategoryTrigger(true),
              disabled: !canCreateSubcategory,
              disabledHint: t('fabCategoryDisabled'),
            },
            {
              id: 'main',
              label: t('fabMainCategory'),
              icon: <Layers className="h-[22px] w-[22px]" strokeWidth={2} aria-hidden />,
              onSelect: () => setOpenNewMainCategoryTrigger(true),
            },
          ]}
        />
      }
    >
      {mainCategoriesQuery.isLoading || categoriesQuery.isLoading ? (
        <ListSkeleton label={tc('laedt')} />
      ) : (
        <CategoryManager
          categories={categories}
          mainCategories={mainCategories}
          transportVehicles={transportVehicles}
          onRefresh={handleRefresh}
          onCategoriesChange={categoriesQuery.setDataAndCache}
          onMainCategoriesChange={mainCategoriesQuery.setDataAndCache}
          openNewMainCategoryTrigger={openNewMainCategoryTrigger}
          onOpenNewMainCategoryConsumed={() => setOpenNewMainCategoryTrigger(false)}
          openNewCategoryTrigger={openNewCategoryTrigger}
          onOpenNewCategoryConsumed={() => setOpenNewCategoryTrigger(false)}
        />
      )}
    </ConfigPageLayout>
  )
}
