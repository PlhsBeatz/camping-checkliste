'use client'

/**
 * Druckansicht einer Checkliste (#325): /tools/checklisten/druck?id=<id>
 * Gleiche Darstellung und Bedienung wie die Packliste-Druckansicht.
 */
import { Suspense, useMemo } from 'react'
import { useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { useQuery } from '@tanstack/react-query'
import { BrandSpinner } from '@/components/brand-spinner'
import { ListSkeleton } from '@/components/list-skeleton'
import { PrintDocumentView } from '@/components/print-document-view'
import { PrintControls, PrintLayoutFields, PrintSwitch } from '@/components/print-controls'
import { usePrintPresets } from '@/hooks/use-print-presets'
import { fetchApiData } from '@/lib/api-query'
import { queryKeys } from '@/lib/query-keys'
import {
  BUILTIN_CHECKLISTE_PRESETS,
  DEFAULT_CHECKLISTE_PRINT_OPTIONS,
  buildChecklistePrint,
} from '@/lib/checkliste-print'
import type { ChecklisteMitStruktur } from '@/lib/db/types'

function DruckInner() {
  const t = useTranslations('checklisten.druck')
  const tp = useTranslations('print')
  const id = useSearchParams().get('id')
  const presets = usePrintPresets(
    'checkliste',
    DEFAULT_CHECKLISTE_PRINT_OPTIONS,
    BUILTIN_CHECKLISTE_PRESETS
  )
  const o = presets.options
  // Gleicher Key wie im Checklisten-Tool → bereits geladene Daten werden wiederverwendet
  const query = useQuery({
    queryKey: queryKeys.checklisten.tree,
    queryFn: () =>
      fetchApiData<ChecklisteMitStruktur[]>('/api/checklisten', { cache: 'no-store' }),
  })
  const list = query.data?.find((c) => c.id === id) ?? null
  const doc = useMemo(() => (list ? buildChecklistePrint(list, o) : null), [list, o])
  const backHref = id ? `/tools/checklisten?id=${encodeURIComponent(id)}` : '/tools/checklisten'

  let content: React.ReactNode
  if (!id) {
    content = <p className="text-sm text-muted-foreground">{t('keineAuswahl')}</p>
  } else if (query.isError || (query.isFetched && !list)) {
    content = <p className="text-sm text-destructive">{t('loadFailed')}</p>
  } else if (!doc) {
    content = <ListSkeleton rows={6} label={t('loading')} />
  } else {
    content = (
      <PrintDocumentView
        doc={doc}
        layout={o}
        emptyText={doc.total === 0 ? t('leer') : t('allesErledigt')}
      />
    )
  }

  return (
    <main className="min-h-dvh bg-background print:bg-white">
      <div className="mx-auto max-w-4xl px-4 py-4 space-y-6 print:p-0 print:max-w-none">
        <PrintControls
          backHref={backHref}
          backLabel={t('back')}
          presets={presets.presets}
          activePresetId={presets.activePresetId}
          onApplyPreset={presets.applyPreset}
          onSavePreset={presets.savePreset}
          onDeletePreset={presets.deletePreset}
          canPrint={Boolean(doc)}
        >
          <PrintSwitch
            id="print-open"
            label={tp('onlyOpen')}
            checked={o.onlyOpen}
            onChange={(onlyOpen) => presets.setOptions({ onlyOpen })}
          />
          <PrintLayoutFields layout={o} onChange={presets.setOptions} />
        </PrintControls>
        <div className="rounded-xl border border-subtle bg-card p-4 sm:p-6 shadow-sm print:border-0 print:shadow-none print:p-0">
          {content}
        </div>
      </div>
    </main>
  )
}

export default function ChecklisteDruckPage() {
  const tp = useTranslations('print')
  return (
    <Suspense fallback={<BrandSpinner label={tp('pageLoading')} />}>
      <DruckInner />
    </Suspense>
  )
}
