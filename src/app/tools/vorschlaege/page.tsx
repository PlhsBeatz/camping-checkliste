'use client'

import { Suspense, useCallback } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { PageShell } from '@/components/page-shell'
import { PageHeader } from '@/components/page-header'
import { CardGridSkeleton } from '@/components/list-skeleton'
import { SeiteLaedt } from '@/components/seite-laedt'
import { EinklappZeile } from '@/components/einklapp-zeile'
import { useEinklappListe } from '@/hooks/use-einklapp-liste'
import { SmartSuggestionCard } from '@/components/smart-suggestion-card'
import { BrandEmptyState } from '@/components/brand-empty-state'
import {
  EMPTY_ILLUSTRATION_CLASS,
  SuggestionsEmptyIllustration,
} from '@/components/brand-empty-illustrations'
import { TempPromoteEquipmentDialog } from '@/components/temp-promote-equipment-dialog'
import { fetchApiData } from '@/lib/api-query'
import { queryKeys } from '@/lib/query-keys'
import type { SmartSuggestion } from '@/lib/smart-suggestions'
import { notifySmartSuggestionsChanged } from '@/lib/smart-suggestions-events'
import { useSmartSuggestionAct } from '@/hooks/use-smart-suggestion-act'
import { useSuggestionFocusFlash, useSuggestionFocusId } from '@/hooks/use-suggestion-focus-flash'
import { useAuth } from '@/components/auth-provider'
import { useTempPromoteEquipment } from '@/hooks/use-temp-promote-equipment'

const EMPTY_SUGGESTIONS: SmartSuggestion[] = []

const vorschlagKey = (s: SmartSuggestion) => s.id

function VorschlaegePageContent() {
  const t = useTranslations('vorschlaege')
  const focusId = useSuggestionFocusId()
  const { canAccessConfig } = useAuth()
  const { data: items = EMPTY_SUGGESTIONS, isLoading, refetch } = useQuery({
    queryKey: queryKeys.suggestions.list,
    queryFn: async () => {
      const data = await fetchApiData<SmartSuggestion[]>('/api/suggestions', { cache: 'no-store' })
      notifySmartSuggestionsChanged(data.length)
      return data
    },
    // Vorschläge ändern sich serverseitig (Cron/Ingest) – beim Öffnen immer frisch
    staleTime: 0,
  })
  const eintraege = useEinklappListe(items, vorschlagKey, isLoading ? 'laedt' : 'geladen')
  const load = useCallback(async () => {
    await refetch()
  }, [refetch])

  const { busyId, act } = useSmartSuggestionAct(load)
  const focusReady = Boolean(focusId && items.some((s) => s.id === focusId))
  const flashing = useSuggestionFocusFlash(focusReady ? focusId : null)

  const { opening, openingId, openForSuggestion, dialogState } = useTempPromoteEquipment({
    onCompleted: load,
  })

  const handleCardAct = useCallback(
    (suggestion: SmartSuggestion, action: 'accept' | 'dismiss' | 'snooze', extra?: { url?: string }) => {
      if (action === 'accept' && suggestion.kind === 'temp_promote' && canAccessConfig) {
        void openForSuggestion(suggestion)
        return
      }
      void act(suggestion.id, action, extra)
    },
    [act, canAccessConfig, openForSuggestion]
  )

  return (
    <PageShell
      rahmen
      containerClassName="flex flex-col min-h-screen gap-6"
      afterContent={
        canAccessConfig ? <TempPromoteEquipmentDialog state={dialogState} /> : null
      }
    >
      <PageHeader
        hilfe="optimierungen"
        title={t('title')}
        subtitle={t('subtitle')}
      />

      {isLoading ? (
        <VorschlaegeSkeleton />
      ) : eintraege.length === 0 ? (
        <BrandEmptyState
          illustration={
            <SuggestionsEmptyIllustration className={EMPTY_ILLUSTRATION_CLASS} />
          }
          title={t('emptyTitle')}
          description={t('emptyDescription')}
        />
      ) : (
        <div className="grid gap-x-4 xl:grid-cols-2 min-w-0">
          {eintraege.map(({ key, item: s, bewegung }) => (
            <EinklappZeile key={key} bewegung={bewegung}>
              <div className="h-full pb-4">
                <SmartSuggestionCard
                  suggestion={s}
                  busy={busyId === s.id || (opening && openingId === s.id)}
                  highlighted={flashing && s.id === focusId}
                  canCreateEquipment={canAccessConfig}
                  onAct={(action, extra) => handleCardAct(s, action, extra)}
                />
              </div>
            </EinklappZeile>
          ))}
        </div>
      )}
    </PageShell>
  )
}

function VorschlaegeSkeleton() {
  const tc = useTranslations('common')
  return <CardGridSkeleton label={tc('laedt')} className="sm:grid-cols-1 xl:grid-cols-2" />
}

function VorschlaegeLoadingFallback() {
  const t = useTranslations('vorschlaege')
  return (
    <SeiteLaedt title={t('title')} subtitle={t('subtitle')} containerClassName="flex flex-col min-h-screen gap-6">
      <VorschlaegeSkeleton />
    </SeiteLaedt>
  )
}

export default function VorschlaegePage() {
  return (
    <Suspense fallback={<VorschlaegeLoadingFallback />}>
      <VorschlaegePageContent />
    </Suspense>
  )
}
