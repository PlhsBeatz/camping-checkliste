'use client'

import { useTranslations } from 'next-intl'
import { Badge } from '@/components/ui/badge'
import { cn } from '@/lib/utils'
import type { FaelligkeitAmpelStatus } from '@/lib/faelligkeit-status'

/** Farben wie Packliste-Checkboxen (grün/orange) + Theme-destructive für Überfällig */
const AMPEL_CLASS: Record<FaelligkeitAmpelStatus, string> = {
  ueberfaellig: 'bg-destructive text-destructive-foreground',
  bald_faellig: 'bg-[rgb(230,126,34)] text-white',
  ok: 'bg-primary text-white',
  nur_info: 'bg-muted text-muted-foreground',
}

export function FaelligkeitAmpelBadge({
  status,
  className,
  compact,
}: {
  status: FaelligkeitAmpelStatus
  className?: string
  compact?: boolean
}) {
  const t = useTranslations('wartung.ampel')
  return (
    <Badge
      variant="secondary"
      className={cn('font-normal', AMPEL_CLASS[status], className)}
    >
      {compact ? (status === 'ueberfaellig' ? '!' : status === 'bald_faellig' ? '~' : '') : t(status)}
    </Badge>
  )
}
