'use client'

import { useTranslations } from 'next-intl'
import { Label } from '@/components/ui/label'
import { AuswahlChip } from '@/components/auswahl-felder'
import type { TagGroupForEquipment } from '@/lib/equipment-form'

interface EquipmentTagsBlockProps {
  groups: TagGroupForEquipment[]
  selectedTagIds: string[]
  onToggleTag: (tagId: string, checked: boolean) => void
  idPrefix: string
}

export function EquipmentTagsBlock({
  groups,
  selectedTagIds,
  onToggleTag,
  idPrefix,
}: EquipmentTagsBlockProps) {
  const t = useTranslations('equipment.tags')
  return (
    <div className="space-y-4">
      {groups.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('empty')}</p>
      ) : (
        groups.map(({ kat, tags: catTags }) => (
          <div key={kat.id} className="space-y-2">
            <Label>{kat.titel}</Label>
            <div className="flex flex-wrap gap-2">
              {catTags.map((tag) => (
                <AuswahlChip
                  key={tag.id}
                  id={`${idPrefix}-tag-${tag.id}`}
                  checked={selectedTagIds.includes(tag.id)}
                  onCheckedChange={(checked) => onToggleTag(tag.id, checked)}
                >
                  {tag.titel}
                </AuswahlChip>
              ))}
            </div>
          </div>
        ))
      )}
    </div>
  )
}
