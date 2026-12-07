'use client'

import { useTranslations } from 'next-intl'
/** Dialog „Gegenstände hinzufügen“ der Packliste (#245). */
import type { RefObject } from 'react'
import { Search } from 'lucide-react'
import { ResponsiveModal } from '@/components/ui/responsive-modal'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Checkbox } from '@/components/ui/checkbox'
import { formatWeight } from '@/lib/utils'
import type { EquipmentGroup } from '../_lib/group-equipment'

export type AddEquipmentDialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  searchTerm: string
  setSearchTerm: (value: string) => void
  groupedAvailableEquipment: EquipmentGroup[]
  selectedEquipmentIds: Set<string>
  handleToggleEquipmentSelection: (equipmentId: string) => void
  handleAddSelectedEquipment: () => void | Promise<void>
  isLoading: boolean
  addDialogScrollRef: RefObject<HTMLDivElement | null>
  /** „Neu“ / „Neu anlegen“: Einzel-Dialog mit dem Suchbegriff öffnen */
  onCreateNew: () => void
  onCancel: () => void
}

export function AddEquipmentDialog({
  open,
  onOpenChange,
  searchTerm,
  setSearchTerm,
  groupedAvailableEquipment,
  selectedEquipmentIds,
  handleToggleEquipmentSelection,
  handleAddSelectedEquipment,
  isLoading,
  addDialogScrollRef,
  onCreateNew,
  onCancel,
}: AddEquipmentDialogProps) {
  const t = useTranslations('packliste.addEquipment')
  const tc = useTranslations('common')
  return (
    <ResponsiveModal
      open={open}
      onOpenChange={onOpenChange}
      title={t('title')}
      customContent
      hideCloseButton
      contentClassName="max-w-4xl max-h-[90vh] sm:max-h-[90vh] h-[85vh] sm:h-auto flex flex-col"
    >
      <div className="flex flex-col flex-1 min-h-0 overflow-hidden">
        <div className="px-6 pt-6 pb-0 flex-shrink-0 flex items-center justify-between gap-2">
          <h2 className="text-lg font-semibold">{t('title')}</h2>
          <Button
            variant="outline"
            size="sm"
            onClick={onCreateNew}
          >
            {t('new')}
          </Button>
        </div>

        {/* Search Bar */}
        <div className="px-6 pt-4 pb-4 flex-shrink-0">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder={t('searchPlaceholder')}
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="pl-10"
            />
          </div>
        </div>

        {/* Equipment List - Scrollable */}
        <div
          ref={addDialogScrollRef}
          className="flex-1 overflow-y-auto overflow-x-hidden px-6 py-4 min-w-0"
        >
          {groupedAvailableEquipment.length === 0 ? (
            <div className="text-center py-12 text-muted-foreground space-y-4">
              <p>
                {searchTerm ? t('noMatches') : t('allOnList')}
              </p>
              {searchTerm && (
                <Button
                  variant="default"
                  size="sm"
                  className="bg-primary hover:bg-primary/90"
                  onClick={onCreateNew}
                >
                  {t('createNew')}
                </Button>
              )}
            </div>
          ) : (
            <div className="space-y-6">
              {groupedAvailableEquipment.map(mainGroup => (
                <div key={mainGroup.id} data-main-category={mainGroup.name}>
                  {/* Main Category Header */}
                  <div className="bg-primary text-white px-4 py-2 rounded-t-lg font-bold">
                    {mainGroup.name}
                  </div>

                  {/* Categories */}
                  {mainGroup.categories.map(category => (
                    <div
                      key={category.id}
                      data-main-category={mainGroup.name}
                      data-category={category.name}
                      className="border-x border-b border-subtle last:rounded-b-lg"
                    >
                      {/* Category Header */}
                      <div className="bg-muted/50 px-4 py-2 font-semibold text-sm">
                        {t('categoryCount', { name: category.name, count: category.items.length })}
                      </div>

                      {/* Items */}
                      <div className="divide-y divide-gray-200 dark:divide-white/10 bg-card">
                        {category.items.map(item => (
                          <div
                            key={item.id}
                            className="flex items-center gap-3 px-4 py-3 bg-card hover:bg-muted cursor-pointer min-w-0"
                            onClick={() => handleToggleEquipmentSelection(item.id)}
                          >
                            <Checkbox
                              checked={selectedEquipmentIds.has(item.id)}
                              onCheckedChange={() => handleToggleEquipmentSelection(item.id)}
                              onClick={(e) => e.stopPropagation()}
                              className="flex-shrink-0"
                            />
                            <div className="flex-1 min-w-0 overflow-hidden">
                              <div className="font-medium truncate">{item.was}</div>
                              {item.details && (
                                <div className="text-sm text-muted-foreground truncate">
                                  {item.details}
                                </div>
                              )}
                            </div>
                            {item.einzelgewicht != null && (
                              <div className="text-sm text-muted-foreground flex-shrink-0">
                                {formatWeight(item.einzelgewicht)}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Footer - Sticky */}
        <div className="px-6 pt-4 pb-6 bg-card flex gap-2 flex-shrink-0">
          <Button
            onClick={handleAddSelectedEquipment}
            disabled={selectedEquipmentIds.size === 0 || isLoading}
            className="flex-1 bg-primary hover:bg-primary/90"
          >
            {isLoading ? t('adding') : t('add', { count: selectedEquipmentIds.size })}
          </Button>
          <Button
            variant="outline"
            onClick={onCancel}
            disabled={isLoading}
          >
            {tc('cancel')}
          </Button>
        </div>
      </div>
    </ResponsiveModal>
  )
}
