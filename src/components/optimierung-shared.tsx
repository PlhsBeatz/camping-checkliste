'use client'

import {
  ChevronsUp,
  ChevronUp,
  ChevronDown,
} from 'lucide-react'
import type {
  Optimierung,
  OptimierungPrioritaet,
  OptimierungStatus,
  Vacation,
} from '@/lib/db/types'
import { useCallback } from 'react'
import { useTranslations } from 'next-intl'
import {
  describeFaelligkeit,
  type FaelligkeitHinweis,
  type OptimierungFaelligkeitModus,
} from '@/lib/optimierung-faelligkeit'
import { formatDate } from '@/lib/i18n/format'
import { cn } from '@/lib/utils'

export const OPT_CHECKBOX_CLASS =
  'h-6 w-6 min-h-6 min-w-6 rounded-md border-2 border-gray-300 data-[state=checked]:bg-primary data-[state=checked]:border-primary'

export const STATUS_LIST_ORDER: OptimierungStatus[] = [
  'in_arbeit',
  'geplant',
  'idee',
  'erledigt',
  'verworfen',
]

/** Status, die im Bearbeiten-Dialog wählbar sind (Anzeigenamen: `optimierungen.status`) */
export const STATUS_WORKFLOW_ORDER: OptimierungStatus[] = ['idee', 'geplant', 'in_arbeit']

/** Prioritäten in Anzeige-Reihenfolge (Anzeigenamen: `optimierungen.prio`) */
export const PRIO_ORDER: OptimierungPrioritaet[] = ['niedrig', 'mittel', 'hoch']

export type OptimierungEditForm = {
  titel: string
  notiz: string
  status: OptimierungStatus
  prioritaet: OptimierungPrioritaet
  faelligkeit_modus: OptimierungFaelligkeitModus | ''
  links: string[]
}

export function emptyOptimierungForm(): OptimierungEditForm {
  return {
    titel: '',
    notiz: '',
    status: 'idee',
    prioritaet: 'mittel',
    faelligkeit_modus: '',
    links: [''],
  }
}

export function formFromOptimierung(item: Optimierung): OptimierungEditForm {
  const urls = (item.links ?? []).map((l) => l.url)
  return {
    titel: item.titel,
    notiz: item.notiz ?? '',
    status: item.status,
    prioritaet: item.prioritaet ?? 'mittel',
    faelligkeit_modus: item.faelligkeit_modus ?? '',
    links: urls.length > 0 ? urls : [''],
  }
}

export function isWorkflowStatus(status: OptimierungStatus): boolean {
  return status === 'idee' || status === 'geplant' || status === 'in_arbeit'
}

export function showsFaelligkeitFields(status: OptimierungStatus): boolean {
  return status !== 'idee' && status !== 'verworfen'
}

/** Übersetzte Texte zur Fälligkeit (Hinweis unter dem Chip, Zeile in Liste/Detail) */
export function useFaelligkeitTexte() {
  const t = useTranslations('optimierungen.faelligkeit')

  const hinweisText = useCallback(
    (hinweis: FaelligkeitHinweis | null): string | null => {
      if (!hinweis) return null
      if (hinweis.kind === 'keinUrlaub') return t('keinUrlaub')
      return t('faelligAm', {
        datum: formatDate(hinweis.datum, { day: '2-digit', month: '2-digit', year: 'numeric' }),
      })
    },
    [t]
  )

  const listLine = useCallback(
    (item: Optimierung, vacations: Vacation[]): string | null => {
      if (!item.faelligkeit_modus) return null
      const label = t(`modus.${item.faelligkeit_modus}`)
      const detail = hinweisText(
        describeFaelligkeit(item.faelligkeit_modus, item.faellig_am, vacations)
      )
      return detail ? t('line', { label, detail }) : label
    },
    [t, hinweisText]
  )

  const modusLabel = useCallback(
    (modus: OptimierungFaelligkeitModus) => t(`modus.${modus}`),
    [t]
  )

  return { hinweisText, listLine, modusLabel }
}

export function truncateForUndoToast(s: string, maxLen: number): string {
  const t = s.trim()
  if (t.length <= maxLen) return t
  return `${t.slice(0, maxLen)}…`
}

export function openExternalUrl(raw: string): void {
  const trimmed = raw.trim()
  if (!trimmed) return
  const href = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`
  window.open(href, '_blank', 'noopener,noreferrer')
}

export function formatLinkMenuLabel(url: string, maxLen = 40): string {
  const t = url.trim()
  if (t.length <= maxLen) return t
  return `${t.slice(0, maxLen)}…`
}

export function optimierungFotoSrc(fotoId: string): string {
  return `/api/optimierungen/fotos/${encodeURIComponent(fotoId)}/image`
}

export function SegmentedButtons<T extends string>({
  value,
  options,
  onChange,
  ariaLabel,
}: {
  value: T | ''
  options: { value: T; label: string }[]
  onChange: (v: T) => void
  ariaLabel: string
}) {
  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      className="mt-1 flex w-full rounded-lg border border-input bg-muted/40 p-0.5"
    >
      {options.map((opt) => {
        const selected = value === opt.value
        return (
          <button
            key={opt.value}
            type="button"
            role="radio"
            aria-checked={selected}
            onClick={() => onChange(opt.value)}
            className={cn(
              'flex-1 rounded-md px-2 py-2 text-xs sm:text-sm font-medium transition-colors',
              selected
                ? 'bg-primary text-white shadow-sm'
                : 'text-muted-foreground hover:text-foreground hover:bg-background/80'
            )}
          >
            {opt.label}
          </button>
        )
      })}
    </div>
  )
}

export function PrioritaetIcon({ prio }: { prio: OptimierungPrioritaet }) {
  const t = useTranslations('optimierungen')
  const label = t('prioAria', { prio: t(`prio.${prio}`) })
  const base =
    'inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full ring-1'

  if (prio === 'hoch') {
    return (
      <span
        className={cn(
          base,
          'bg-[rgb(230,126,34)]/15 text-[rgb(230,126,34)] ring-[rgb(230,126,34)]/40'
        )}
        title={label}
        aria-label={label}
      >
        <ChevronsUp className="h-3 w-3" strokeWidth={2.75} />
      </span>
    )
  }
  if (prio === 'mittel') {
    return (
      <span
        className={cn(
          base,
          'bg-primary/10 text-brand-heading ring-primary/30'
        )}
        title={label}
        aria-label={label}
      >
        <ChevronUp className="h-3 w-3" strokeWidth={2.5} />
      </span>
    )
  }
  return (
    <span
      className={cn(
        base,
        'bg-muted/80 text-muted-foreground ring-primary/20'
      )}
      title={label}
      aria-label={label}
    >
      <ChevronDown className="h-3 w-3" strokeWidth={2.5} />
    </span>
  )
}
