'use client'

import { useTranslations } from 'next-intl'
import { useState } from 'react'
import { History } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover'

export const CHANGED_FIELD_RING =
  'ring-2 ring-accent-orange border-accent-orange focus-visible:ring-accent-orange'

export function PreviousValuePopover({
  previousValue,
  onKeepPrevious,
}: {
  previousValue: string
  onKeepPrevious?: () => void
}) {
  const t = useTranslations('changedField')
  const [open, setOpen] = useState(false)

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="shrink-0 rounded p-0.5 text-accent-orange hover:bg-accent-orange/10"
          aria-label={t('vorherigerWert', { value: previousValue })}
          title={t('vorherTitel', { value: previousValue })}
        >
          <History className="h-3.5 w-3.5" />
        </button>
      </PopoverTrigger>
      <PopoverContent side="top" align="end" className="w-auto p-2.5">
        <p className="text-xs text-muted-foreground">
          {t.rich('vorher', {
            value: previousValue,
            strong: (chunks) => <span className="font-medium text-foreground">{chunks}</span>,
          })}
        </p>
        {onKeepPrevious && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="mt-2 h-7 w-full text-xs"
            onClick={() => {
              onKeepPrevious()
              setOpen(false)
            }}
          >
            {t('behalten')}
          </Button>
        )}
      </PopoverContent>
    </Popover>
  )
}
