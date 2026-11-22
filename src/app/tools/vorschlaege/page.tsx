'use client'

import { Suspense, useCallback } from 'react'
import { useQuery } from '@tanstack/react-query'
import { PageShell } from '@/components/page-shell'
import { PageHeader } from '@/components/page-header'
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

function VorschlaegePageContent() {
  const focusId = useSuggestionFocusId()
  const { canAccessConfig } = useAuth()
  const { data: items = EMPTY_SUGGESTIONS, refetch } = useQuery({
    queryKey: queryKeys.suggestions.list,
    queryFn: async () => {
      const data = await fetchApiData<SmartSuggestion[]>('/api/suggestions', { cache: 'no-store' })
      notifySmartSuggestionsChanged(data.length)
      return data
    },
    // Vorschläge ändern sich serverseitig (Cron/Ingest) – beim Öffnen immer frisch
    staleTime: 0,
  })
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
      containerClassName="flex flex-col min-h-screen gap-6"
      afterContent={
        canAccessConfig ? <TempPromoteEquipmentDialog state={dialogState} /> : null
      }
    >
      <PageHeader
        title="Vorschläge"
        subtitle={
          <>
            Muster aus euren Packlisten und Campingplätzen – nichts wird still gespeichert.
            „Später“ blendet einen Hinweis für 7 Tage aus.
          </>
        }
      />

      {items.length === 0 ? (
        <BrandEmptyState
          illustration={
            <SuggestionsEmptyIllustration className={EMPTY_ILLUSTRATION_CLASS} />
          }
          title="Alles im Lot"
          description="Gerade gibt es nichts zu prüfen. Sobald sich Muster aus euren Packlisten oder Campingplätzen ergeben, erscheinen die Hinweise hier."
        />
      ) : (
        <div className="grid gap-4 xl:grid-cols-2 min-w-0">
          {items.map((s) => (
            <SmartSuggestionCard
              key={s.id}
              suggestion={s}
              busy={busyId === s.id || (opening && openingId === s.id)}
              highlighted={flashing && s.id === focusId}
              canCreateEquipment={canAccessConfig}
              onAct={(action, extra) => handleCardAct(s, action, extra)}
            />
          ))}
        </div>
      )}
    </PageShell>
  )
}

export default function VorschlaegePage() {
  return (
    <Suspense fallback={null}>
      <VorschlaegePageContent />
    </Suspense>
  )
}
