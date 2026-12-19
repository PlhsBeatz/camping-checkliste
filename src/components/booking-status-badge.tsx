import { BUCHUNGSSTATUS_LABELS, type Buchungsstatus } from '@/lib/booking-types'
import { cn } from '@/lib/utils'
import { useTranslations } from 'next-intl'

const TONE: Record<Buchungsstatus, string> = {
  angefragt: 'bg-brand-orange/15 text-accent-orange',
  gebucht: 'bg-brand-muted text-brand-heading',
  bezahlt: 'bg-brand-muted text-brand-heading',
  storniert: 'bg-destructive/10 text-destructive',
}

/**
 * Buchungsstatus als kleine Pille (Angefragt orange, Gebucht/Bezahlt grün, Storniert rot).
 * Ohne Status: gestrichelte Pille „Keine Buchung“ als Hinweis, dass noch nichts erfasst ist.
 */
export function BookingStatusBadge({
  status,
  className,
}: {
  status: string | null | undefined
  className?: string
}) {
  const t = useTranslations('buchung')
  if (!status) {
    return (
      <span
        className={cn(
          'inline-flex items-center rounded-full border border-dashed border-muted-foreground/50 px-2 py-px text-[11px] font-medium text-muted-foreground',
          className
        )}
      >
        {t('keineBuchung')}
      </span>
    )
  }
  const known = status in TONE ? (status as Buchungsstatus) : null
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium',
        known ? TONE[known] : 'bg-muted text-muted-foreground',
        className
      )}
    >
      {known ? BUCHUNGSSTATUS_LABELS[known] : status}
    </span>
  )
}
