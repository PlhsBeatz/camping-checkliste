'use client'

import { useCallback, useEffect, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { ExternalLink, Map } from 'lucide-react'
import { CAMPINGPLATZ_KARTE } from '@/components/campingplatz-detail/campingplatz-detail-skeleton'
import { Button } from '@/components/ui/button'
import { SmartSuggestionCard } from '@/components/smart-suggestion-card'
import { useSmartSuggestionAct } from '@/hooks/use-smart-suggestion-act'
import { useSuggestionFocusFlash, useSuggestionFocusId } from '@/hooks/use-suggestion-focus-flash'
import { cn } from '@/lib/utils'
import { fetchApiData } from '@/lib/api-query'
import { queryKeys } from '@/lib/query-keys'
import type { SmartSuggestion } from '@/lib/smart-suggestions'
import { notifySmartSuggestionsChanged, SMART_SUGGESTIONS_CHANGED_EVENT } from '@/lib/smart-suggestions-events'
import { PLATZPLAN_SECTION_ID, suggestionDomId } from '@/lib/smart-suggestion-focus'

export function CampingplatzPlatzplanSection({
  campingplatzId,
  platzplanUrl,
  platzplanHinweis,
  canManage,
  onRefresh,
}: {
  campingplatzId: string
  platzplanUrl: string | null
  platzplanHinweis: string | null | undefined
  canManage: boolean
  onRefresh: () => Promise<void>
}) {
  const tPlan = useTranslations('campingplaetze.platzplan')
  const highlightId = useSuggestionFocusId()
  const [fromPlatzplanHash, setFromPlatzplanHash] = useState(false)
  const queryClient = useQueryClient()
  const suggestionKey = queryKeys.suggestions.platzplan(campingplatzId)
  const suggestionEnabled = canManage && !platzplanUrl
  const { data: loadedSuggestion, refetch } = useQuery({
    queryKey: suggestionKey,
    enabled: suggestionEnabled,
    staleTime: 0,
    queryFn: async () => {
      const list = await fetchApiData<SmartSuggestion[]>(
        `/api/suggestions?kind=platzplan&kontextId=${encodeURIComponent(campingplatzId)}`,
        { cache: 'no-store' }
      )
      return list[0] ?? null
    },
  })
  const suggestion = suggestionEnabled ? (loadedSuggestion ?? null) : null

  const loadSuggestion = useCallback(async () => {
    if (suggestionEnabled) await refetch()
  }, [suggestionEnabled, refetch])

  useEffect(() => {
    const onChange = () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.suggestions.platzplan(campingplatzId) })
    }
    window.addEventListener(SMART_SUGGESTIONS_CHANGED_EVENT, onChange)
    return () => window.removeEventListener(SMART_SUGGESTIONS_CHANGED_EVENT, onChange)
  }, [queryClient, campingplatzId])

  useEffect(() => {
    setFromPlatzplanHash(window.location.hash === `#${PLATZPLAN_SECTION_ID}`)
  }, [campingplatzId])

  const afterAct = useCallback(async () => {
    notifySmartSuggestionsChanged()
    await onRefresh()
    await loadSuggestion()
  }, [loadSuggestion, onRefresh])

  const { busyId, act } = useSmartSuggestionAct(afterAct)
  const flashId = highlightId || (fromPlatzplanHash && suggestion ? suggestion.id : null)
  const flashing = useSuggestionFocusFlash(suggestion && flashId === suggestion.id ? flashId : null)

  useEffect(() => {
    if (typeof window === 'undefined') return
    if (window.location.hash !== `#${PLATZPLAN_SECTION_ID}`) return
    const targetId = suggestion ? suggestionDomId(suggestion.id) : PLATZPLAN_SECTION_ID
    const t = window.setTimeout(() => {
      document.getElementById(targetId)?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    }, 80)
    return () => window.clearTimeout(t)
  }, [campingplatzId, suggestion, platzplanUrl])

  const hint = platzplanHinweis?.trim() ?? ''

  return (
    <section id={PLATZPLAN_SECTION_ID} className={cn(CAMPINGPLATZ_KARTE, 'space-y-3 p-4 scroll-mt-28 md:p-5')}>
      <h2 className="text-base font-semibold text-brand-heading">{tPlan('title')}</h2>
      {platzplanUrl ? (
        <div className="space-y-2">
          <Button
            type="button"
            variant="outline"
            className="gap-2 max-md:h-11"
            asChild
          >
            <a href={platzplanUrl} target="_blank" rel="noopener noreferrer">
              <Map className="h-4 w-4 shrink-0" aria-hidden />
              {tPlan('open')}
              <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden />
            </a>
          </Button>
          {hint ? (
            <p className="text-sm text-muted-foreground whitespace-pre-wrap">{hint}</p>
          ) : null}
        </div>
      ) : suggestion ? (
        <SmartSuggestionCard
          suggestion={suggestion}
          busy={busyId === suggestion.id}
          highlighted={flashing}
          onAct={(action, extra) => void act(suggestion.id, action, extra)}
        />
      ) : (
        <p className="text-sm text-muted-foreground">
          {tPlan('none')}
          {hint ? ` ${hint}` : ''}
        </p>
      )}
    </section>
  )
}
