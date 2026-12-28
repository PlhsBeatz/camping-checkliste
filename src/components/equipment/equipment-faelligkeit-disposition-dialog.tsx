'use client'

import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { ResponsiveModal } from '@/components/ui/responsive-modal'
import type { Faelligkeit } from '@/lib/db/wartung'
import type { EquipmentFaelligkeitDisposition } from '@/lib/db/wartung'

export type ReplaceWartungDisposition = Extract<
  EquipmentFaelligkeitDisposition,
  'keep' | 'transfer' | 'archive_and_create'
>
export type RetireWartungDisposition = Extract<EquipmentFaelligkeitDisposition, 'keep' | 'archive'>

interface EquipmentFaelligkeitDispositionDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  mode: 'replace' | 'retire'
  items: Faelligkeit[]
  sourceName?: string
  /** Statt `sourceName`, wenn mehrere Gegenstände auf einmal ausgemustert werden */
  sourceCount?: number
  onConfirm: (disposition: EquipmentFaelligkeitDisposition) => void
  isLoading?: boolean
}

export function EquipmentFaelligkeitDispositionDialog({
  open,
  onOpenChange,
  mode,
  items,
  sourceName = '',
  sourceCount,
  onConfirm,
  isLoading = false,
}: EquipmentFaelligkeitDispositionDialogProps) {
  const t = useTranslations('equipment.wartungDisposition')
  return (
    <ResponsiveModal
      open={open}
      onOpenChange={onOpenChange}
      title={t('title')}
      description={
        mode === 'replace'
          ? t('replaceDescription', { name: sourceName })
          : sourceCount !== undefined
            ? t('retireManyDescription', { count: sourceCount })
            : t('retireDescription', { name: sourceName })
      }
      contentClassName="max-w-lg"
    >
      <div className="space-y-4">
        <ul className="space-y-1.5 text-sm">
          {items.map((item) => (
            <li key={item.id} className="rounded-md border px-3 py-2">
              <span className="font-medium">{item.name}</span>
              {item.naechste_faelligkeit ? (
                <span className="block text-xs text-muted-foreground">
                  {t('next', { date: item.naechste_faelligkeit })}
                </span>
              ) : null}
            </li>
          ))}
        </ul>

        <div className="space-y-2">
          <Label>{t('choice')}</Label>
          <div className="flex flex-col gap-2">
            {mode === 'replace' && (
              <Button
                type="button"
                className="justify-start h-auto whitespace-normal py-2"
                onClick={() => onConfirm('transfer')}
                disabled={isLoading}
              >
                {t('transfer')}
              </Button>
            )}
            {mode === 'replace' && (
              <Button
                type="button"
                variant="outline"
                className="justify-start h-auto whitespace-normal py-2"
                onClick={() => onConfirm('archive_and_create')}
                disabled={isLoading}
              >
                {t('archiveAndCreate')}
              </Button>
            )}
            {mode === 'retire' && (
              <Button
                type="button"
                className="justify-start h-auto whitespace-normal py-2"
                onClick={() => onConfirm('archive')}
                disabled={isLoading}
              >
                {t('archive')}
              </Button>
            )}
            <Button
              type="button"
              variant="outline"
              className="justify-start h-auto whitespace-normal py-2"
              onClick={() => onConfirm('keep')}
              disabled={isLoading}
            >
              {t('keep')}
            </Button>
          </div>
          {mode === 'replace' && (
            <p className="text-xs text-muted-foreground">
              {t('keepHint')}
            </p>
          )}
        </div>
      </div>
    </ResponsiveModal>
  )
}
