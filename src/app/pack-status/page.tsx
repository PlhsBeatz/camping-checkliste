'use client'

import { apiFehlertext } from '@/lib/api-fehlertext'
import { useState, useEffect, useCallback, useRef, Suspense } from 'react'
import { useTranslations } from 'next-intl'
import { useSearchParams } from 'next/navigation'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { PageShell } from '@/components/page-shell'
import { PageHeader } from '@/components/page-header'
import { Scale, Package, TrendingUp, AlertTriangle, ChevronDown, ChevronUp, Loader2 } from 'lucide-react'
import { Progress } from '@/components/ui/progress'
import { formatWeight, parseWeightInput } from '@/lib/utils'
import { formatNumber } from '@/lib/i18n/format'
import { Vacation } from '@/lib/db/types'
import type { ApiResponse } from '@/lib/api-types'
import type {
  PackStatusData,
  PackStatusTransportOverview,
  PackStatusEntryOhneGewicht,
  PackStatusProgressHauptkategorie,
  PackEntryWeightScope,
} from '@/lib/db/pack-status'
import {  getCachedPackStatus, enqueueSync } from '@/lib/offline-sync'
import {  cachePackStatus } from '@/lib/offline-db'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useVacationsQuery } from '@/hooks/use-stammdaten-queries'
import { queryKeys } from '@/lib/query-keys'
import { usePackingSync } from '@/hooks/use-packing-sync'
import { showOfflineToast, showOfflineErrorToast, isOffline } from '@/lib/offline-toast'
import { PullToRefreshWrapper } from '@/components/pull-to-refresh-wrapper'
import { BrandIconWell } from '@/components/brand-icon-well'
import { WeightInput } from '@/components/ui/weight-input'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { Label } from '@/components/ui/label'
import { cn } from '@/lib/utils'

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
  const tc = useTranslations('common')
  const searchParams = useSearchParams()
  const urlVacationId = searchParams.get('vacation')

  const queryClient = useQueryClient()
  /** Echtzeit-Nachladen ohne Lade-Anzeige */
  const silentRefreshRef = useRef(false)
  const { data: vacations, isFetched: vacationsFetched } = useVacationsQuery()
  const [selectedVacationId, setSelectedVacationId] = useState<string | null>(null)
  const lastPackStatusFetchAtRef = useRef(0)
  const appliedUrlVacationIdRef = useRef<string | null | undefined>(undefined)

  // Urlaub wählen: URL → zuletzt in der Packliste gewählter → nächster
  useEffect(() => {
    if (!vacationsFetched || vacations.length === 0) return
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
  }, [vacationsFetched, vacations, urlVacationId, selectedVacationId])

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


  const currentVacation = vacations.find((v) => v.id === selectedVacationId)

  return (
    <PageShell containerClassName="space-y-6">
      <PullToRefreshWrapper onRefresh={fetchPackStatus}>
        <div className="space-y-6">
          <PageHeader
            title="Pack-Status"
            subtitle={currentVacation?.titel ?? '—'}
          />

          {!selectedVacationId && (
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

          {selectedVacationId && isLoading && (
            <Card>
              <CardContent className="pt-6">
                <p className="text-muted-foreground text-center">{tc('loading')}</p>
              </CardContent>
            </Card>
          )}

          {selectedVacationId && !isLoading && packStatus && (
            <div className="space-y-6">
              {/* Gewichtsübersicht pro Transportmittel */}
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2 text-lg">
                    <BrandIconWell>
                      <Scale className="h-4 w-4" />
                    </BrandIconWell>
                    {t('gewichtTitel')}
                  </CardTitle>
                  <CardDescription>
                    {t('gewichtBeschreibung')}
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <div className="space-y-6">
                    {packStatus.transportOverview.map((ov: PackStatusTransportOverview) => (
                      <TransportWeightCard
                        key={ov.transportId}
                        data={ov}
                        missingWeightCount={
                          packStatus.entriesOhneGewicht.filter((e) => e.transport_id === ov.transportId)
                            .length
                        }
                      />
                    ))}
                    {packStatus.transportOverview.length === 0 && (
                      <p className="text-sm text-muted-foreground">
                        {t('keineTransportmittel')}
                      </p>
                    )}
                  </div>
                </CardContent>
              </Card>

              {/* Packlisten-Einträge ohne Gewichtsangabe */}
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2 text-lg">
                    <BrandIconWell>
                      <Package className="h-4 w-4" />
                    </BrandIconWell>
                    {t('ohneGewichtTitel')}
                  </CardTitle>
                  <CardDescription>
                    {t('ohneGewichtBeschreibung')}
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <EntriesOhneGewichtList
                    entries={packStatus.entriesOhneGewicht}
                    vacationId={selectedVacationId}
                    onSaved={(data) => {
                      setPackStatus(data)
                      if (selectedVacationId) {
                        void cachePackStatus(selectedVacationId, data)
                      }
                    }}
                  />
                </CardContent>
              </Card>

              {/* Packfortschritt je Hauptkategorie */}
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2 text-lg">
                    <BrandIconWell>
                      <TrendingUp className="h-4 w-4" />
                    </BrandIconWell>
                    {t('fortschrittTitel')}
                  </CardTitle>
                  <CardDescription>
                    {t('fortschrittBeschreibung')}
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <ProgressByMainCategory items={packStatus.progressHauptkategorien} />
                </CardContent>
              </Card>
            </div>
          )}
        </div>
      </PullToRefreshWrapper>
    </PageShell>
  )
}

function TransportWeightCard({
  data,
  missingWeightCount = 0,
}: {
  data: PackStatusTransportOverview
  missingWeightCount?: number
}) {
  const t = useTranslations('packStatus.transport')
  const {
    transportName,
    zuladung,
    festInstalliert,
    beladung,
    personenGewicht = 0,
    anbautenGewicht = 0,
    reserve,
    stuetzlastLimit,
    anbauOhneTraeger,
    traegerHinweis,
    fahrzeugtyp,
  } = data
  const isAnbauCard =
    fahrzeugtyp === 'dachbox' || fahrzeugtyp === 'hecktraeger'
  const showPersonen = !isAnbauCard && personenGewicht > 0
  const showAnbauten = !isAnbauCard && anbautenGewicht > 0
  const reservePct = zuladung > 0 ? (reserve / zuladung) * 100 : 0
  const isNegative = reserve < 0
  const isLow = !isNegative && reservePct < 10 && reservePct >= 0

  const pct = (kg: number) => (zuladung > 0 ? (kg / zuladung) * 100 : 0)
  const festPct = pct(festInstalliert)
  const beladPct = pct(beladung)
  const personenPct = pct(showPersonen ? personenGewicht : 0)
  const anbautenPct = pct(showAnbauten ? anbautenGewicht : 0)
  const reservePctBar = zuladung > 0 ? Math.max(0, (reserve / zuladung) * 100) : 0

  const reserveColorClass = isNegative ? 'text-red-600' : isLow ? 'text-amber-600' : 'text-emerald-600'
  const reserveDotClass = isNegative ? 'bg-red-400' : isLow ? 'bg-amber-400' : 'bg-emerald-400'
  const capacityLabel = isAnbauCard ? t('traglast') : t('zuladung')

  const legendRows: Array<{
    key: string
    dotClass: string
    label: string
    value: string
    valueClass?: string
  }> = [
    {
      key: 'fest',
      dotClass: 'bg-amber-200',
      label: t('festInstalliert'),
      value: formatWeight(festInstalliert, 0),
    },
    {
      key: 'beladung',
      dotClass: 'bg-primary/80',
      label: t('beladung'),
      value: formatWeight(beladung, 0),
    },
  ]
  if (showPersonen) {
    legendRows.push({
      key: 'personen',
      dotClass: 'bg-accent-orange',
      label: t('personen'),
      value: formatWeight(personenGewicht, 0),
    })
  }
  if (showAnbauten) {
    legendRows.push({
      key: 'anbauten',
      dotClass: 'bg-violet-400',
      label: t('anbauten'),
      value: formatWeight(anbautenGewicht, 0),
    })
  }
  legendRows.push({
    key: 'reserve',
    dotClass: reserveDotClass,
    label: t('reserve'),
    value: formatWeight(reserve, 0),
    valueClass: cn('font-semibold', reserveColorClass),
  })

  return (
    <div className="rounded-xl border border-border bg-card p-4 sm:p-5">
      <div className="flex items-start justify-between gap-3 mb-4">
        <div>
          <h3 className="font-semibold text-brand-heading">{transportName}</h3>
          {traegerHinweis && (
            <p className="text-xs text-muted-foreground mt-0.5">{traegerHinweis}</p>
          )}
          {anbauOhneTraeger && (
            <p className="text-xs text-amber-600 mt-0.5">{t('keinTraeger')}</p>
          )}
        </div>
        <div className="text-right shrink-0">
          <span className="text-xs text-muted-foreground block">{capacityLabel}</span>
          <span className="font-semibold tabular-nums">{formatWeight(zuladung, 0)}</span>
        </div>
      </div>

      <div className="space-y-3 mb-4">
        <div className="h-8 rounded-lg overflow-hidden flex bg-muted">
          {festPct > 0 && (
            <div
              className="bg-amber-200 min-w-0 transition-all"
              style={{ width: `${festPct}%` }}
              title="Fest installiert"
            />
          )}
          {beladPct > 0 && (
            <div
              className="bg-primary/80 min-w-0 transition-all"
              style={{ width: `${beladPct}%` }}
              title="Beladung"
            />
          )}
          {personenPct > 0 && (
            <div
              className="bg-accent-orange min-w-0 transition-all"
              style={{ width: `${personenPct}%` }}
              title="Personen"
            />
          )}
          {anbautenPct > 0 && (
            <div
              className="bg-violet-400 min-w-0 transition-all"
              style={{ width: `${anbautenPct}%` }}
              title="Anbauten"
            />
          )}
          <div
            className={cn(
              'min-w-0 transition-all',
              isNegative ? 'bg-red-400 flex-1' : isLow ? 'bg-amber-400' : 'bg-emerald-400',
              !isNegative && reservePctBar === 0 && 'flex-1'
            )}
            style={{ width: isNegative ? undefined : `${reservePctBar}%` }}
            title="Reserve"
          />
        </div>

        <div className="space-y-2 text-sm">
          {legendRows.map((row) => (
            <div key={row.key} className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 min-w-0">
                <span className={cn('h-2.5 w-2.5 rounded-full shrink-0', row.dotClass)} />
                <span className="text-muted-foreground truncate">{row.label}</span>
              </div>
              <span className={cn('font-medium tabular-nums shrink-0', row.valueClass)}>
                {row.value}
              </span>
            </div>
          ))}
          {stuetzlastLimit != null && stuetzlastLimit > 0 && (
            <p className="text-xs text-muted-foreground pt-1">
              {t('stuetzlastLimit', { weight: formatWeight(stuetzlastLimit, 0) })}
            </p>
          )}
        </div>
      </div>

      {missingWeightCount > 0 && (
        <p className="text-xs text-muted-foreground mb-2">
          {t('ohneGewichtHinweis', { count: missingWeightCount })}
        </p>
      )}

      {isNegative && (
        <p className="text-xs text-red-600 flex items-center gap-1">
          <AlertTriangle className="h-4 w-4" />
          {t('ueberladung')}
        </p>
      )}
      {isLow && !isNegative && (
        <p className="text-xs text-amber-600 flex items-center gap-1">
          <AlertTriangle className="h-4 w-4" />
          {t('geringeReserve', { percent: formatNumber(reservePct, { maximumFractionDigits: 0 }) })}
        </p>
      )}
    </div>
  )
}

function MissingWeightEntryRow({
  entry,
  vacationId,
  onSaved,
}: {
  entry: PackStatusEntryOhneGewicht
  vacationId: string
  onSaved: (data: PackStatusData) => void
}) {
  const t = useTranslations('packStatus.entry')
  const tc = useTranslations('common')
  const [expanded, setExpanded] = useState(false)
  const [weightStr, setWeightStr] = useState('')
  const [scope, setScope] = useState<PackEntryWeightScope>('packlist')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const parsedWeight = parseWeightInput(weightStr)
  const effectiveQty = entry.effective_anzahl ?? entry.anzahl
  const totalWeight =
    parsedWeight != null && parsedWeight > 0 && effectiveQty > 0
      ? parsedWeight * effectiveQty
      : null
  const isPersonBound = entry.mitreisenden_typ != null && entry.mitreisenden_typ !== 'pauschal'

  const handleSave = async () => {
    if (parsedWeight == null || parsedWeight <= 0) {
      setError('Bitte ein gültiges Gewicht eingeben.')
      return
    }
    setSaving(true)
    setError(null)
    const payload = {
      packEntryId: entry.id,
      weight: parsedWeight,
      scope: entry.is_temporaer ? ('packlist' as const) : scope,
    }

    try {
      const res = await fetch('/api/pack-status/entry-weight', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const data = (await res.json()) as ApiResponse<PackStatusData>
      if (data.success && data.data) {
        onSaved(data.data)
        setExpanded(false)
        setWeightStr('')
        return
      }
      setError(apiFehlertext(data) ?? 'Speichern fehlgeschlagen.')
    } catch {
      if (isOffline()) {
        await enqueueSync('pack-status-entry-weight', 'patch', entry.id, payload, { vacationId })
        showOfflineToast({ description: 'Gewicht wird synchronisiert, sobald Sie online sind.' })
        setExpanded(false)
        setWeightStr('')
        setError(null)
        return
      }
      setError('Netzwerkfehler beim Speichern.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <li className="rounded-lg border border-border overflow-hidden">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="flex w-full items-center justify-between text-sm py-2 px-3 bg-muted/60 hover:bg-muted transition-colors text-left"
      >
        <span className="font-medium">{entry.was}</span>
        <span className="flex items-center gap-2 shrink-0 ml-2">
          <span className="text-muted-foreground tabular-nums text-right whitespace-nowrap">
            {t('menge', { count: effectiveQty })}
          </span>
          {expanded ? (
            <ChevronUp className="h-4 w-4 text-muted-foreground" />
          ) : (
            <ChevronDown className="h-4 w-4 text-muted-foreground" />
          )}
        </span>
      </button>

      {expanded && (
        <div className="p-3 space-y-4 bg-card border-t border-border">
          <div>
            <Label htmlFor={`weight-${entry.id}`} className="text-xs text-muted-foreground mb-1.5 block">
              {t('gewichtStueck')}
            </Label>
            <WeightInput
              id={`weight-${entry.id}`}
              value={weightStr}
              onChange={(v) => {
                setWeightStr(v)
                setError(null)
              }}
              placeholder="0"
              className="max-w-[160px]"
            />
          </div>

          {!entry.is_temporaer && (
            <RadioGroup
              value={scope}
              onValueChange={(v) => setScope(v as PackEntryWeightScope)}
              className="space-y-3"
            >
              <div className="flex items-start gap-2">
                <RadioGroupItem value="packlist" id={`scope-packlist-${entry.id}`} className="mt-0.5" />
                <Label htmlFor={`scope-packlist-${entry.id}`} className="font-normal cursor-pointer">
                  {t('nurUrlaub')}
                </Label>
              </div>
              <div className="flex items-start gap-2">
                <RadioGroupItem value="equipment" id={`scope-equipment-${entry.id}`} className="mt-0.5" />
                <Label htmlFor={`scope-equipment-${entry.id}`} className="font-normal cursor-pointer">
                  {t('inAusruestung')}
                </Label>
              </div>
            </RadioGroup>
          )}

          {entry.is_temporaer && (
            <p className="text-xs text-muted-foreground">
              {t('temporaer')}
            </p>
          )}

          {totalWeight != null && (
            <p className="text-sm text-muted-foreground">
              {t.rich('gesamt', {
                total: formatWeight(totalWeight, 1),
                strong: (chunks) => <span className="font-medium text-foreground">{chunks}</span>,
              })}
              {' '}
              {isPersonBound && entry.personen_anzahl != null && entry.personen_anzahl > 0
                ? t('rechnungPersonen', {
                    qty: effectiveQty,
                    weight: formatWeight(parsedWeight!, 1),
                    persons: entry.personen_anzahl,
                  })
                : t('rechnung', { qty: effectiveQty, weight: formatWeight(parsedWeight!, 1) })}
            </p>
          )}

          {error && <p className="text-xs text-red-600">{error}</p>}

          <Button size="sm" onClick={handleSave} disabled={saving || parsedWeight == null || parsedWeight <= 0}>
            {saving ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin mr-1.5" />
                {tc('saving')}
              </>
            ) : (
              tc('save')
            )}
          </Button>
        </div>
      )}
    </li>
  )
}

function EntriesOhneGewichtList({
  entries,
  vacationId,
  onSaved,
}: {
  entries: PackStatusEntryOhneGewicht[]
  vacationId: string
  onSaved: (data: PackStatusData) => void
}) {
  const t = useTranslations('packStatus.list')
  // Nach Transport gruppieren, dann nach Hauptkategorie
  const byTransport = entries.reduce<Record<string, PackStatusEntryOhneGewicht[]>>((acc, e) => {
    const transportKey = e.transport_name?.trim() || t('ohneTransport')
    if (!acc[transportKey]) acc[transportKey] = []
    acc[transportKey].push(e)
    return acc
  }, {})

  if (entries.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        {t('alleMitGewicht')}
      </p>
    )
  }

  return (
    <div className="space-y-6">
      {Object.entries(byTransport).map(([transportName, transportItems]) => {
        const byHauptkategorie = transportItems.reduce<Record<string, PackStatusEntryOhneGewicht[]>>(
          (acc, e) => {
            const k = e.hauptkategorie || t('ohneKategorie')
            if (!acc[k]) acc[k] = []
            acc[k].push(e)
            return acc
          },
          {}
        )
        return (
          <div key={transportName}>
            <h3 className="text-sm font-semibold text-brand-heading mb-3">{transportName}</h3>
            <div className="space-y-4">
              {Object.entries(byHauptkategorie).map(([kategorie, items]) => (
                <div key={`${transportName}-${kategorie}`}>
                  <h4 className="text-xs font-medium text-muted-foreground mb-1.5">{kategorie}</h4>
                  <ul className="space-y-1.5">
                    {items.map((e) => (
                      <MissingWeightEntryRow
                        key={e.id}
                        entry={e}
                        vacationId={vacationId}
                        onSaved={onSaved}
                      />
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </div>
        )
      })}
    </div>
  )
}

function ProgressByMainCategory({ items }: { items: PackStatusProgressHauptkategorie[] }) {
  const t = useTranslations('packStatus.progress')
  if (items.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        {t('leer')}
      </p>
    )
  }

  return (
    <div className="space-y-4">
      {items.map((item) => (
        <div key={item.hauptkategorie}>
          <div className="flex items-center justify-between text-sm mb-1.5">
            <span className="font-medium">{item.hauptkategorie}</span>
            <span className="text-muted-foreground tabular-nums">
              {t('wert', { gepackt: item.gepackt, gesamt: item.gesamt, prozent: item.prozent })}
            </span>
          </div>
          <Progress
            value={item.prozent}
            className="h-2"
            aria-label={`Packfortschritt ${item.hauptkategorie}`}
          />
        </div>
      ))}
    </div>
  )
}

function PackStatusLoadingFallback() {
  const t = useTranslations('packStatus')
  return (
    <div className="min-h-screen bg-scroll-pattern flex items-center justify-center">
      <div className="text-center">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary mx-auto mb-4" />
        <p className="text-muted-foreground">{t('laedt')}</p>
      </div>
    </div>
  )
}

export default function PackStatusPage() {
  return (
    <Suspense fallback={<PackStatusLoadingFallback />}>
      <PackStatusContent />
    </Suspense>
  )
}
