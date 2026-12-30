'use client'

import { apiFehlertext } from '@/lib/api-fehlertext'
import { useState, useEffect, useCallback, useRef, Suspense } from 'react'
import { useTranslations } from 'next-intl'
import { useSearchParams } from 'next/navigation'
import { AlertTriangle } from 'lucide-react'
import { Card, CardContent } from '@/components/ui/card'
import { PageShell } from '@/components/page-shell'
import { KopfzeileSkeleton } from '@/components/list-skeleton'
import { SeiteLaedt } from '@/components/seite-laedt'
import { PageHeader } from '@/components/page-header'
import { EintraegeOhneGewicht } from '@/components/pack-status/eintraege-ohne-gewicht'
import { FahrzeugKarte } from '@/components/pack-status/fahrzeug-karte'
import {
  FAHRZEUG_RASTER,
  PACK_STATUS_RASTER,
  PackStatusSkeleton,
} from '@/components/pack-status/pack-status-skeleton'
import { Packfortschritt } from '@/components/pack-status/packfortschritt'
import type { Vacation } from '@/lib/db/types'
import type { ApiResponse } from '@/lib/api-types'
import type { PackStatusData } from '@/lib/db/pack-status'
import { getCachedPackStatus } from '@/lib/offline-sync'
import { cachePackStatus } from '@/lib/offline-db'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useVacationsQuery } from '@/hooks/use-stammdaten-queries'
import { queryKeys } from '@/lib/query-keys'
import { usePackingSync } from '@/hooks/use-packing-sync'
import { showOfflineToast, showOfflineErrorToast, isOffline } from '@/lib/offline-toast'
import { PullToRefreshWrapper } from '@/components/pull-to-refresh-wrapper'

/**
 * Nach externem WS-Update: Refetches drosseln.
 * 20 s – Pack-Status-Aggregationen sind teuer (D1 rows_read); UI darf etwas träger sein.
 */
const WS_FETCH_COOLDOWN_MS = 20_000

type PackStatusResult = { packStatus: PackStatusData | null; error: string | null }

/** Pack-Status laden; offline den zuletzt gespeicherten Snapshot. Fehler kommen als `error`. */
async function loadPackStatus(vacationId: string): Promise<PackStatusResult> {
  try {
    const res = await fetch(`/api/pack-status?vacationId=${vacationId}`)
    const data = (await res.json()) as ApiResponse<PackStatusData>
    if (data.success && data.data) {
      // In IndexedDB spiegeln, damit der Status auch offline verfügbar ist.
      await cachePackStatus(vacationId, data.data).catch((e) =>
        console.warn('cachePackStatus failed:', e)
      )
      return { packStatus: data.data, error: null }
    }
    return { packStatus: null, error: apiFehlertext(data) ?? 'Pack-Status konnte nicht geladen werden.' }
  } catch (e) {
    console.error('Failed to fetch pack status:', e)
    if (!isOffline()) return { packStatus: null, error: 'Netzwerkfehler beim Laden.' }
    const cached = await getCachedPackStatus(vacationId)
    if (cached) {
      showOfflineToast({ description: 'Pack-Status aus dem lokalen Cache.' })
      return { packStatus: cached, error: null }
    }
    showOfflineErrorToast('Pack-Status für diesen Urlaub ist offline noch nicht verfügbar.')
    return {
      packStatus: null,
      error: 'Offline und kein zwischengespeicherter Pack-Status für diesen Urlaub.',
    }
  }
}

const findNextVacation = (vacations: Vacation[]): Vacation | null => {
  if (vacations.length === 0) return null
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  const cutoffDate = new Date(today)
  cutoffDate.setDate(cutoffDate.getDate() - 7)
  const valid = vacations.filter((v) => {
    const endDate = new Date(v.enddatum)
    endDate.setHours(0, 0, 0, 0)
    return endDate >= cutoffDate
  })
  if (valid.length === 0) return null
  const upcoming = valid.filter((v) => new Date(v.startdatum) >= today)
  const toUse = upcoming.length > 0 ? upcoming : valid
  return toUse.sort((a, b) => new Date(a.startdatum).getTime() - new Date(b.startdatum).getTime())[0] ?? null
}

function PackStatusContent() {
  const t = useTranslations('packStatus')
  const searchParams = useSearchParams()
  const urlVacationId = searchParams.get('vacation')

  const queryClient = useQueryClient()
  /** Echtzeit-Nachladen ohne Lade-Anzeige */
  const silentRefreshRef = useRef(false)
  /** Letzte Änderung kam über den Live-Sync, nicht aus dieser Ansicht */
  const [fremd, setFremd] = useState(false)
  const { data: vacations, isLoading: vacationsLoading } = useVacationsQuery()
  const [selectedVacationId, setSelectedVacationId] = useState<string | null>(null)
  const lastPackStatusFetchAtRef = useRef(0)
  const appliedUrlVacationIdRef = useRef<string | null | undefined>(undefined)

  // Urlaub wählen: URL → zuletzt in der Packliste gewählter → nächster
  useEffect(() => {
    if (vacationsLoading || vacations.length === 0) return
    // Nach einem Refetch der Urlaubsliste die Auswahl nicht neu bestimmen
    const urlChanged = appliedUrlVacationIdRef.current !== urlVacationId
    appliedUrlVacationIdRef.current = urlVacationId
    if (!urlChanged && selectedVacationId && vacations.some((v) => v.id === selectedVacationId)) {
      return
    }
    const stored =
      urlVacationId && vacations.some((v) => v.id === urlVacationId)
        ? urlVacationId
        : typeof window !== 'undefined'
          ? sessionStorage.getItem('packlistVacationId')
          : null
    if (stored && vacations.some((v) => v.id === stored)) {
      setSelectedVacationId(stored)
    } else {
      const next = findNextVacation(vacations)
      if (next) setSelectedVacationId(next.id)
    }
  }, [vacationsLoading, vacations, urlVacationId, selectedVacationId])

  const statusKey = queryKeys.packStatus.detail(selectedVacationId ?? '')
  const statusQuery = useQuery({
    queryKey: statusKey,
    enabled: !!selectedVacationId,
    // Aggregation ist teuer (D1 rows_read) – frisch halten übernimmt das WS-Update
    queryFn: async () => {
      const result = await loadPackStatus(selectedVacationId!)
      if (result.packStatus) lastPackStatusFetchAtRef.current = Date.now()
      return result
    },
  })
  const packStatus = selectedVacationId ? (statusQuery.data?.packStatus ?? null) : null
  const error = selectedVacationId ? (statusQuery.data?.error ?? null) : null
  const isLoading = !!selectedVacationId && statusQuery.isFetching && !silentRefreshRef.current
  const setPackStatus = (data: PackStatusData) => {
    if (!selectedVacationId) return
    queryClient.setQueryData<PackStatusResult>(queryKeys.packStatus.detail(selectedVacationId), {
      packStatus: data,
      error: null,
    })
  }

  const refetchStatus = statusQuery.refetch
  const fetchPackStatus = useCallback(async () => {
    if (!selectedVacationId) return
    await refetchStatus()
  }, [selectedVacationId, refetchStatus])

  /** Leises Nachladen bei Echtzeit-Updates (ohne Lade-Spinner). */
  const refreshPackStatusFromServer = useCallback(async () => {
    if (!selectedVacationId) return
    if (typeof navigator !== 'undefined' && !navigator.onLine) return
    silentRefreshRef.current = true
    setFremd(true)
    try {
      await refetchStatus()
    } finally {
      silentRefreshRef.current = false
    }
  }, [selectedVacationId, refetchStatus])

  const handlePackingSyncUpdate = useCallback(() => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) return
    if (Date.now() - lastPackStatusFetchAtRef.current < WS_FETCH_COOLDOWN_MS) return
    void refreshPackStatusFromServer()
  }, [refreshPackStatusFromServer])

  usePackingSync(selectedVacationId, handlePackingSyncUpdate)


  // Vor der Auswahl nicht „kein Urlaub“ melden: Liste lädt oder die Auswahl folgt gleich
  const urlaubOffen = !selectedVacationId && (vacationsLoading || findNextVacation(vacations) != null)
  const currentVacation = vacations.find((v) => v.id === selectedVacationId)

  return (
    <PageShell rahmen containerClassName="space-y-6">
      <PageHeader hilfe="packStatus" title={t('titel')} subtitle={currentVacation?.titel ?? (urlaubOffen ? <KopfzeileSkeleton /> : '—')} />
      <PullToRefreshWrapper onRefresh={fetchPackStatus}>
        <div className="space-y-6">
          {!selectedVacationId && !urlaubOffen && (
            <Card>
              <CardContent className="pt-6">
                <p className="text-muted-foreground text-center">
                  {t('keinUrlaub')}
                </p>
              </CardContent>
            </Card>
          )}

          {selectedVacationId && error && (
            <Card className="border-amber-200 bg-amber-50">
              <CardContent className="pt-6">
                <div className="flex items-center gap-2 text-amber-800">
                  <AlertTriangle className="h-5 w-5 flex-shrink-0" />
                  <p>{error}</p>
                </div>
              </CardContent>
            </Card>
          )}

          {(urlaubOffen || (selectedVacationId && isLoading)) && <PackStatusSkeleton label={t('laedtLabel')} />}

          {selectedVacationId && !isLoading && packStatus && (
            // Reihenfolge am Smartphone: Gewicht, Fortschritt, dann die womöglich lange Liste
            <div className={PACK_STATUS_RASTER}>
              <section aria-label={t('gewichtTitel')} className="min-w-0 space-y-3">
                <h2 className="text-base font-bold text-brand-heading">{t('gewichtTitel')}</h2>
                {packStatus.transportOverview.length === 0 ? (
                  <p className="rounded-xl border border-subtle bg-card p-4 text-sm text-muted-foreground shadow-sm">
                    {t('keineTransportmittel')}
                  </p>
                ) : (
                  <div className={FAHRZEUG_RASTER}>
                    {packStatus.transportOverview.map((ov) => (
                      <FahrzeugKarte
                        key={ov.transportId}
                        data={ov}
                        fremd={fremd}
                        ohneGewicht={
                          packStatus.entriesOhneGewicht.filter((e) => e.transport_id === ov.transportId).length
                        }
                      />
                    ))}
                  </div>
                )}
              </section>

              <div className="min-w-0 xl:col-start-2 xl:row-span-2 xl:row-start-1">
                <Packfortschritt items={packStatus.progressHauptkategorien} />
              </div>

              <EintraegeOhneGewicht
                entries={packStatus.entriesOhneGewicht}
                vacationId={selectedVacationId}
                onSaved={(data) => {
                  setFremd(false)
                  setPackStatus(data)
                  void cachePackStatus(selectedVacationId, data)
                }}
              />
            </div>
          )}
        </div>
      </PullToRefreshWrapper>
    </PageShell>
  )
}

function PackStatusLoadingFallback() {
  const t = useTranslations('packStatus')
  return (
    <SeiteLaedt title={t('titel')} subtitle={<KopfzeileSkeleton />}>
      <PackStatusSkeleton label={t('laedtLabel')} />
    </SeiteLaedt>
  )
}

export default function PackStatusPage() {
  return (
    <Suspense fallback={<PackStatusLoadingFallback />}>
      <PackStatusContent />
    </Suspense>
  )
}
