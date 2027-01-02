'use client'

import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { cn } from '@/lib/utils'
import { Edit2, MoreVertical, Trash2, Users, X } from 'lucide-react'

interface BulkSelectionBarProps {
  count: number
  /** Ausgewählte Einträge, die der Filter gerade ausblendet – Aktionen betreffen sie nicht */
  hiddenCount?: number
  onCancel: () => void
  onAssign?: () => void
  onEdit?: () => void
  onDelete?: () => void
}

export function BulkSelectionBar({
  count,
  hiddenCount = 0,
  onCancel,
  onAssign,
  onEdit,
  onDelete,
}: BulkSelectionBarProps) {
  const t = useTranslations('packliste.selection')
  const tc = useTranslations('common')
  const hasSelection = count > 0

  return (
    <div data-unten-belegt className="fixed bottom-0 left-0 right-0 z-40 lg:left-[280px] border-t border-subtle bg-card/95 backdrop-blur-sm shadow-[0_-4px_20px_rgba(0,0,0,0.08)] pb-[env(safe-area-inset-bottom)] motion-safe:animate-in motion-safe:slide-in-from-bottom motion-safe:duration-200 motion-safe:ease-out">
      <div className="flex items-center gap-1.5 px-2 py-2.5 sm:px-4 max-w-3xl mx-auto lg:mx-0 lg:max-w-[1000px] lg:px-8">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={onCancel}
          className="shrink-0"
          aria-label={t('end')}
        >
          <X className="h-5 w-5" />
        </Button>
        <span className="flex-1 text-sm font-medium truncate min-w-0" aria-live="polite">
          {hasSelection ? (
            t('count', { count })
          ) : (
            <span className="text-muted-foreground">{t('select')}</span>
          )}
          {hiddenCount > 0 && (
            <span className="ml-1.5 font-normal text-muted-foreground">
              {t('hidden', { count: hiddenCount })}
            </span>
          )}
        </span>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={onEdit}
          disabled={!hasSelection || !onEdit}
          className={cn('shrink-0 gap-1 px-2 sm:px-3', !onEdit && 'hidden')}
          aria-label={tc('edit')}
        >
          <Edit2 className="h-4 w-4" />
          <span className="hidden sm:inline">{tc('edit')}</span>
        </Button>
        {onAssign && (
          <Button
            type="button"
            size="sm"
            onClick={onAssign}
            disabled={!hasSelection}
            className="shrink-0 gap-1 px-2 sm:px-3 bg-primary hover:bg-primary/90 text-white"
          >
            <Users className="h-4 w-4" />
            <span className="hidden xs:inline sm:inline">{t('assign')}</span>
          </Button>
        )}
        {onDelete && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="shrink-0"
                disabled={!hasSelection}
                aria-label={tc('moreActions')}
              >
                <MoreVertical className="h-5 w-5" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem
                onSelect={onDelete}
                className="text-destructive focus:text-destructive"
              >
                <Trash2 className="h-4 w-4 mr-2" />
                {t('deleteCount', { count })}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
    </div>
  )
}
