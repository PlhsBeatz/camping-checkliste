'use client'

import { apiFehlertext } from '@/lib/api-fehlertext'
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import dynamic from 'next/dynamic'
import Image from 'next/image'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { AlertTriangle, Clock } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { PageShell } from '@/components/page-shell'
import { PageHeader } from '@/components/page-header'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { BrandEmptyState } from '@/components/brand-empty-state'
import {
  EMPTY_ILLUSTRATION_CLASS,
  SuccessEmptyIllustration,
} from '@/components/brand-empty-illustrations'
import { Progress } from '@/components/ui/progress'
import { cn } from '@/lib/utils'
import type { ApiResponse } from '@/lib/api-types'
import {
  MAX_ATTENTION_ITEMS,
  refreshAttentionFeedForToday,
  type AttentionFeed,
  type AttentionItem,
  type AttentionKind,
  type AttentionVacationTile,
  type PackingWeightTone,
  type SnoozedAttentionItem,
} from '@/lib/attention-feed'
import { maxSnoozeUntilYmd, SNOOZE_PRESET_DAYS } from '@/lib/attention-snooze'
import { addCalendarDays, todayInAppTimezone } from '@/lib/app-timezone'
import { formatCalendarDateDe } from '@/lib/booking-stay-dates'
import { CalendarDatePicker } from '@/components/ui/calendar-date-picker'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { queryKeys } from '@/lib/query-keys'
import { getCachedAttentionFeed, cacheAttentionFeed, mitFrist } from '@/lib/offline-db'
import { notifyAttentionChanged } from '@/lib/attention-events'
import { notifySmartSuggestionsChanged } from '@/lib/smart-suggestions-events'
import { HeuteTravelNav } from '@/components/heute-travel-nav'
import { PushDeviceActivatePrompt } from '@/components/push-device-activate'
import { useAuth } from '@/components/auth-provider'
import { usePushSubscribe } from '@/hooks/use-push-subscribe'
import { useUserPushSettings } from '@/hooks/use-user-push-settings'
import {
  attentionCoordsQuery,
  getCachedAttentionPosition,
  getLiveAttentionPosition,
  rememberAttentionPosition,
} from '@/lib/attention-geo-client'
import type { GeoPoint } from '@/lib/sonnen-hub-arrival'
import { vacationTileCoverSrc } from '@/lib/campingplatz-photo-url'
import { BrandIconWell } from '@/components/brand-icon-well'

const TempPromoteEquipmentHost = dynamic(
  () =>
    import('@/components/temp-promote-equipment-host').then((m) => m.TempPromoteEquipmentHost),
  { ssr: false }
)

type KindLabelKey =
  | 'wartung'
  | 'packliste'
  | 'packStatus'
  | 'optimierung'
  | 'restzahlung'
  | 'checkliste'
  | 'urlaub'
  | 'sonne'
  | 'vorschlag'
  | 'verbrauch'
  | 'hinweis'

const KIND_META: Record<AttentionKind, { labelKey: KindLabelKey; icon: string }> = {
  wartung_sicherheit: { labelKey: 'wartung', icon: 'build' },
  wartung: { labelKey: 'wartung', icon: 'build' },
  packing_incomplete: { labelKey: 'packliste', icon: 'checklist' },
  packing_weight: { labelKey: 'packStatus', icon: 'analytics' },
  packing_vorgemerkt: { labelKey: 'packliste', icon: 'checklist' },
  optimierung: { labelKey: 'optimierung', icon: 'tune' },
  restzahlung: { labelKey: 'restzahlung', icon: 'payments' },
  checkliste: { labelKey: 'checkliste', icon: 'fact_check' },
  vacation_next: { labelKey: 'urlaub', icon: 'event' },
  sonnen_ausrichtung: { labelKey: 'sonne', icon: 'wb_sunny' },
  vorschlag: { labelKey: 'vorschlag', icon: 'lightbulb' },
  verbrauch_reichweite: { labelKey: 'verbrauch', icon: 'local_gas_station' },
  verbrauch_endstand: { labelKey: 'verbrauch', icon: 'local_gas_station' },
}

function formatHubDateRange(start: string, end: string): string {
  const [ys, ms, ds] = start.slice(0, 10).split('-')
  const [ye, me, de] = end.slice(0, 10).split('-')
  if (!ys || !ms || !ds || !ye || !me || !de) return `${start} – ${end}`
  return `${ds}.${ms}.${ys} – ${de}.${me}.${ye}`
}

function useVacationCountdownAria(): (tile: AttentionVacationTile) => string | undefined {
  const t = useTranslations('heute.countdown')
  return (tile) => {
    const kind = tile.countdownKind
    const count = tile.countdownDays ?? 0
    if (!kind) return undefined
    if (kind === 'today') return t('ariaToday')
    if (kind === 'last_day') return t('ariaLastDay')
    if (kind === 'remaining') return t('ariaRemaining', { count })
    return t('ariaUntilStart', { count })
  }
}

function VacationCountdown({ tile }: { tile: AttentionVacationTile }) {
  const t = useTranslations('heute.countdown')
  const tCommon = useTranslations('common')
  const kind = tile.countdownKind
  const days = tile.countdownDays
  if (!kind) return null

  if (kind === 'today') {
    return (
      <span className="text-[10px] font-medium leading-tight text-brand-heading shrink-0">
        {t('today')}
      </span>
    )
  }
  if (kind === 'last_day') {
    return (
      <span className="text-[10px] font-medium leading-tight text-right text-brand-heading shrink-0">
        {t('lastDayTop')}
        <span className="block text-muted-foreground font-normal">{t('lastDayBottom')}</span>
      </span>
    )
  }

  return (
    <span className="text-right shrink-0 leading-none">
      <span className="block text-sm font-semibold tabular-nums text-brand-heading">{days}</span>
      <span className="block text-[10px] text-muted-foreground mt-0.5">
        {tCommon('dayWord', { count: days ?? 0 })}
      </span>
    </span>
  )
}

function PackingWeightBadge({
  tone,
  reserveKg,
}: {
  tone: PackingWeightTone
  reserveKg: number
}) {
  const t = useTranslations('heute.weight')
  const kg = Math.round(Math.abs(reserveKg))
  const over = tone === 'over'
  return (
    <span
      className={cn(
        'flex flex-col items-end shrink-0 leading-none',
        over ? 'text-red-600' : 'text-amber-600'
      )}
      title={over ? t('overTitle') : t('lowTitle')}
      aria-label={over ? t('overAria', { kg }) : t('reserveAria', { kg })}
    >
      <span className="material-icons text-lg leading-none block" aria-hidden>
        {'monitor_weight'}
      </span>
      <span className="text-sm font-semibold tabular-nums mt-0.5">{t('kg', { kg })}</span>
      <span className="text-[10px] mt-0.5">{over ? t('over') : t('reserve')}</span>
    </span>
  )
}

function OverviewTile({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} className="block min-w-0 h-full">
      <Card className="h-full min-h-[8.75rem] transition-colors hover:border-primary/40">
        <CardContent className="relative p-3 h-full flex flex-col gap-1.5">{children}</CardContent>
      </Card>
    </Link>
  )
}

function SnoozedCountToggle({
  count,
  showSnoozed,
  onToggle,
}: {
  count: number
  showSnoozed: boolean
  onToggle: () => void
}) {
  const t = useTranslations('heute.snoozed')
  if (count <= 0) return null
  return (
    <button
      type="button"
      className="text-xs text-muted-foreground underline-offset-2 hover:underline hover:text-foreground"
      onClick={onToggle}
      aria-pressed={showSnoozed}
    >
      {showSnoozed ? t('hide') : t('count', { count })}
    </button>
  )
}

/** Längste Wartezeit auf Offline-Daten (Position, Feed-Kopie), bevor der Feed ohne sie weitermacht */
const OFFLINE_FRIST_MS = 1_500

function HeuteHubContent() {
  const router = useRouter()
  const t = useTranslations('heute')
  const tCommon = useTranslations('common')
  const countdownAria = useVacationCountdownAria()
  const { canAccessConfig } = useAuth()
  const pushSubscribe = usePushSubscribe()
  const { settings: pushSettings } = useUserPushSettings(pushSubscribe.subscribed)
  const [snoozingKey, setSnoozingKey] = useState<string | null>(null)
  const [snoozeOpenKey, setSnoozeOpenKey] = useState<string | null>(null)
  const [showSnoozed, setShowSnoozed] = useState(false)
  const [acceptingKey, setAcceptingKey] = useState<string | null>(null)
  const [promoteHostMounted, setPromoteHostMounted] = useState(false)
  const [promoteRequestId, setPromoteRequestId] = useState<string | null>(null)
  const [actionError, setError] = useState<string | null>(null)
  const positionRef = useRef<GeoPoint | null>(null)
  const feedRef = useRef<AttentionFeed | null>(null)
  /** Erst laden, wenn die zuletzt bekannte Position gelesen ist (eine Anfrage statt zwei). */
  const [positionReady, setPositionReady] = useState(false)
  const queryClient = useQueryClient()

  const feedQuery = useQuery({
    queryKey: queryKeys.attention.feed,
    enabled: positionReady,
    // Feed ist zeitkritisch: bei Mount/Reconnect immer neu, aber nie bei Fensterfokus (1102)
    staleTime: 0,
    queryFn: () => loadAttentionFeed(positionRef.current),
  })
  const feed = feedQuery.data ?? null
  const loading = !feedQuery.data && (feedQuery.isPending || feedQuery.isFetching)
  const loadError = feedQuery.isError
    ? feedQuery.error instanceof Error
      ? feedQuery.error.message
      : tCommon('loadFailed')
    : null
  const error = actionError ?? loadError

  const setFeed = useCallback(
    (next: AttentionFeed) => {
      feedRef.current = next
      queryClient.setQueryData(queryKeys.attention.feed, next)
    },
    [queryClient]
  )

  useEffect(() => {
    if (!feedQuery.data) return
    feedRef.current = feedQuery.data
    setError(null)
  }, [feedQuery.data])

  const refetchFeed = feedQuery.refetch
  const load = useCallback(
    async (pos?: GeoPoint | null) => {
      if (pos !== undefined && pos) positionRef.current = pos
      await refetchFeed()
    },
    [refetchFeed]
  )

  useEffect(() => {
    let cancelled = false
    const run = async () => {
      // Höchstens kurz auf die gespeicherte Position warten: Hängt IndexedDB (z. B. während eines
      // Teamwechsels, alter Tab hält die Datenbank), lädt der Feed sonst nie
      const cached = await mitFrist(getCachedAttentionPosition(), OFFLINE_FRIST_MS, null)
      if (cancelled) return
      if (cached) positionRef.current = cached
      setPositionReady(true)
      const live = await getLiveAttentionPosition()
      if (cancelled || !live) return
      await rememberAttentionPosition(live)
      const sameSpot =
        cached != null &&
        Math.abs(cached.lat - live.lat) < 0.0008 &&
        Math.abs(cached.lng - live.lng) < 0.0008
      // Travel-Nav / Sonne brauchen Live-Position; Reichweite ist serverseitig schlank.
      if (sameSpot) return
      positionRef.current = live
      await queryClient.invalidateQueries({ queryKey: queryKeys.attention.feed })
    }
    void run()
    return () => {
      cancelled = true
    }
  }, [queryClient])

  // Resume: nur Countdown lokal (kein /api/attention) – Full-Feed bleibt Mount/Reconnect/Aktionen.
  // Visibility-Network hatte Workers Free (Error 1102) ausgelöst.
  useEffect(() => {
    const syncLocal = () => {
      if (document.visibilityState !== 'visible') return
      const current = feedRef.current
      if (!current) return
      const refreshed = refreshAttentionFeedForToday(current)
      if (refreshed === current) return
      setFeed(refreshed)
      void cacheAttentionFeed(refreshed)
    }
    document.addEventListener('visibilitychange', syncLocal)
    return () => document.removeEventListener('visibilitychange', syncLocal)
  }, [setFeed])

  const acceptPackingAdd = async (item: AttentionItem) => {
    if (!item.suggestionId) return
    setAcceptingKey(item.key)
    setError(null)
    try {
      const res = await fetch('/api/suggestions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: item.suggestionId, action: 'accept' }),
      })
      const json = (await res.json()) as ApiResponse<unknown>
      if (!res.ok || !json.success) {
        setError(apiFehlertext(json) || t('addFailed'))
        return
      }
      notifySmartSuggestionsChanged()
      await load()
    } catch (e) {
      setError(e instanceof Error ? e.message : t('addFailed'))
    } finally {
      setAcceptingKey(null)
    }
  }

  const openTempPromote = useCallback((suggestionId: string) => {
    setPromoteHostMounted(true)
    setPromoteRequestId(suggestionId)
  }, [])

  const clearPromoteRequest = useCallback(() => {
    setPromoteRequestId(null)
  }, [])

  const onTempPromoteCompleted = useCallback(async () => {
    notifySmartSuggestionsChanged()
    await load()
  }, [load])

  const snooze = async (
    item: AttentionItem,
    opts: { days: number } | { until: string }
  ) => {
    setSnoozingKey(item.key)
    setError(null)
    try {
      const pos = positionRef.current
      const res = await fetch('/api/attention/snooze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          item_key: item.key,
          ...opts,
          ...(pos ? { lat: pos.lat, lng: pos.lng } : {}),
        }),
      })
      const json = (await res.json()) as ApiResponse<AttentionFeed> & { error?: string }
      if (!res.ok || !json.success || !json.data) {
        setError(apiFehlertext(json) || t('snoozeFailed'))
        return
      }
      setFeed(json.data)
      setSnoozeOpenKey(null)
      await cacheAttentionFeed(json.data)
      notifyAttentionChanged(json.data.badgeCount)
    } finally {
      setSnoozingKey(null)
    }
  }

  const items =
    feed?.items.filter((item) => item.kind !== 'vacation_next').slice(0, MAX_ATTENTION_ITEMS) ?? []
  const snoozedItems = (feed?.snoozedItems ?? []).filter(
    (item) => item.kind !== 'vacation_next'
  )
  const todayYmd = todayInAppTimezone()
  const snoozeMinYmd = addCalendarDays(todayYmd, 1)

  return (
    <PageShell
      contentClassName="bg-scroll-pattern"
      containerClassName="space-y-6"
      afterContent={
        canAccessConfig && promoteHostMounted ? (
          <TempPromoteEquipmentHost
            requestId={promoteRequestId}
            onRequestClear={clearPromoteRequest}
            onCompleted={onTempPromoteCompleted}
          />
        ) : null
      }
    >
      <PageHeader
        title={t('title')}
        subtitle={feed?.headline ?? (loading ? tCommon('loading') : tCommon('emptyValue'))}
      />

          <PushDeviceActivatePrompt
            accountPushEnabled={pushSettings?.enabled ?? false}
            deviceSubscribed={pushSubscribe.subscribed}
            pushSupported={pushSubscribe.supported}
            statusReady={pushSubscribe.ready}
            onActivate={pushSubscribe.subscribe}
            activateError={pushSubscribe.lastError}
            variant="banner"
            className="mx-0 mb-0"
          />

          {loading && !feed ? (
            <p className="text-sm text-muted-foreground py-8 text-center">{tCommon('loading')}</p>
          ) : null}

          {error && !feed ? (
            <p className="text-sm text-destructive py-8 text-center">{error}</p>
          ) : null}

          {feed ? (
            <>
              <section className="space-y-3">
                <h3 className="text-sm font-medium tracking-wide text-muted-foreground">
                  {t('overview')}
                </h3>
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                  <OverviewTile href={feed.packing?.href ?? '/packliste'}>
                    {feed.packing?.weightTone && feed.packing.weightReserveKg != null ? (
                      <span className="absolute top-3 right-3">
                        <PackingWeightBadge
                          tone={feed.packing.weightTone}
                          reserveKg={feed.packing.weightReserveKg}
                        />
                      </span>
                    ) : null}
                    <BrandIconWell icon="checklist" />
                    <p
                      className={cn(
                        'text-[11px] font-medium uppercase tracking-wide text-muted-foreground',
                        feed.packing?.weightTone && 'pr-14'
                      )}
                    >
                      {t('packliste')}
                    </p>
                    {feed.packing ? (
                      <>
                        <p
                          className={cn(
                            'text-sm font-medium text-brand-heading tabular-nums leading-snug',
                            feed.packing.weightTone && 'pr-14'
                          )}
                        >
                          {feed.packing.packed}/{feed.packing.total}
                          <span className="text-muted-foreground font-normal">{t('packed')}</span>
                        </p>
                        <Progress
                          value={feed.packing.percent}
                          className="h-1.5 mt-auto"
                          aria-label={t('packProgress')}
                        />
                        <p className="text-xs text-muted-foreground tabular-nums">
                          {t('percent', { percent: feed.packing.percent })}
                        </p>
                      </>
                    ) : (
                      <p className="text-sm text-muted-foreground mt-auto">{t('openPackliste')}</p>
                    )}
                  </OverviewTile>

                  <OverviewTile href={feed.vacationTile?.href ?? '/urlaube'}>
                    {feed.vacationTile?.countdownKind ? (
                      <span
                        className="absolute top-3 right-3"
                        aria-label={countdownAria(feed.vacationTile)}
                      >
                        <VacationCountdown tile={feed.vacationTile} />
                      </span>
                    ) : null}
                    {(() => {
                      // Enger Mittelausschnitt statt Vollbild-Verkleinerung – Motiv bleibt erkennbar.
                      const coverUrl = vacationTileCoverSrc(feed.vacationTile, 160)
                      if (coverUrl) {
                        return (
                          <div className="h-10 w-10 shrink-0 overflow-hidden rounded-lg bg-muted">
                            <Image
                              src={coverUrl}
                              alt=""
                              width={80}
                              height={80}
                              unoptimized
                              className="h-full w-full scale-[1.85] object-cover object-center"
                            />
                          </div>
                        )
                      }
                      return <BrandIconWell icon="event" />
                    })()}
                    <p
                      className={cn(
                        'text-[11px] font-medium uppercase tracking-wide text-muted-foreground',
                        feed.vacationTile?.countdownKind && 'pr-10'
                      )}
                    >
                      {t('urlaub')}
                    </p>
                    {feed.vacationTile ? (
                      <>
                        <p
                          className={cn(
                            'text-sm font-medium text-brand-heading leading-snug line-clamp-2',
                            feed.vacationTile.countdownKind && 'pr-10'
                          )}
                        >
                          {feed.vacationTile.titel}
                        </p>
                        <p className="text-xs text-muted-foreground tabular-nums">
                          {formatHubDateRange(
                            feed.vacationTile.startdatum,
                            feed.vacationTile.enddatum
                          )}
                        </p>
                        {feed.vacationTile.campingplatzName ? (
                          <p className="text-xs text-muted-foreground truncate mt-auto">
                            {feed.vacationTile.campingplatzName}
                            {feed.vacationTile.extraCampingCount > 0
                              ? ` +${feed.vacationTile.extraCampingCount}`
                              : ''}
                          </p>
                        ) : null}
                      </>
                    ) : (
                      <p className="text-sm text-muted-foreground mt-auto">{t('createUrlaub')}</p>
                    )}
                  </OverviewTile>
                </div>
                {feed.travelNav ? <HeuteTravelNav nav={feed.travelNav} /> : null}
              </section>

              {items.length > 0 ? (
                <section className="space-y-2">
                  <div className="flex items-baseline justify-between gap-2">
                    <h3 className="text-sm font-medium tracking-wide text-muted-foreground">
                      {t('nowImportant')}
                    </h3>
                    <SnoozedCountToggle
                      count={feed.snoozedCount}
                      showSnoozed={showSnoozed}
                      onToggle={() => setShowSnoozed((v) => !v)}
                    />
                  </div>
                  {error ? <p className="text-xs text-destructive">{error}</p> : null}
                  <ul className="space-y-2">
                    {items.map((item) => {
                      const meta = KIND_META[item.kind] ?? { labelKey: 'hinweis' as const, icon: 'info' }
                      const danger =
                        item.kind === 'wartung_sicherheit' ||
                        item.kind === 'packing_weight' ||
                        item.verbrauchAmpel === 'kritisch'
                      const canAddToPacklist =
                        item.suggestionKind === 'packing_add' && Boolean(item.suggestionId)
                      const canPromoteTemp =
                        canAccessConfig &&
                        item.suggestionKind === 'temp_promote' &&
                        Boolean(item.suggestionId)
                      const promotingThis =
                        canPromoteTemp &&
                        promoteRequestId === item.suggestionId
                      const itemBusy =
                        snoozingKey === item.key ||
                        acceptingKey === item.key ||
                        promotingThis
                      const snoozeMaxYmd = maxSnoozeUntilYmd({
                        todayYmd,
                        dueYmd: item.dueYmd,
                        sicherheitsrelevant: item.sicherheitsrelevant,
                      })
                      const customDateAllowed =
                        !snoozeMaxYmd || snoozeMaxYmd >= snoozeMinYmd
                      const bodyClassName = 'flex items-start gap-3 min-w-0 w-full text-left'
                      const body = (
                        <>
                          <BrandIconWell
                            icon={meta.icon}
                            danger={danger}
                            className="mt-0.5"
                          />
                          <div className="min-w-0 flex-1">
                            <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                              {t(`kind.${meta.labelKey}`)}
                            </p>
                            <p className="font-medium text-sm text-brand-heading leading-snug">
                              {item.title}
                            </p>
                            <p className="text-xs text-muted-foreground mt-0.5">{item.reason}</p>
                            {canAddToPacklist && item.vacationTitel ? (
                              <p className="text-xs font-medium text-brand-heading mt-1">
                                {t('packlisteFor', { titel: item.vacationTitel })}
                              </p>
                            ) : null}
                            {item.risk ? (
                              <p className="text-xs text-destructive/80 mt-1 flex items-start gap-1">
                                <AlertTriangle className="h-3 w-3 mt-0.5 shrink-0" />
                                {item.risk}
                              </p>
                            ) : null}
                          </div>
                        </>
                      )
                      return (
                        <li key={item.key}>
                          <Card className={cn(danger && 'border-destructive/40')}>
                            <CardContent className="p-3 space-y-2">
                              {canPromoteTemp ? (
                                <button
                                  type="button"
                                  className={bodyClassName}
                                  disabled={itemBusy}
                                  onClick={() => openTempPromote(item.suggestionId!)}
                                >
                                  {body}
                                </button>
                              ) : (
                                <Link href={item.href} className={bodyClassName}>
                                  {body}
                                </Link>
                              )}
                              {canAddToPacklist || canPromoteTemp || item.snoozeAllowed ? (
                                <div className="pl-8 flex flex-wrap gap-1.5 items-center">
                                  {canAddToPacklist && snoozeOpenKey !== item.key ? (
                                    <Button
                                      type="button"
                                      size="sm"
                                      className="h-8 bg-primary hover:bg-primary/90 text-white"
                                      disabled={itemBusy}
                                      onClick={() => void acceptPackingAdd(item)}
                                    >
                                      {acceptingKey === item.key ? t('adding') : t('addToPackliste')}
                                    </Button>
                                  ) : null}
                                  {canPromoteTemp && snoozeOpenKey !== item.key ? (
                                    <Button
                                      type="button"
                                      size="sm"
                                      className="h-8 bg-primary hover:bg-primary/90 text-white"
                                      disabled={itemBusy}
                                      onClick={() => openTempPromote(item.suggestionId!)}
                                    >
                                      {promotingThis ? t('opening') : t('createInEquipment')}
                                    </Button>
                                  ) : null}
                                  {item.snoozeAllowed ? (
                                    snoozeOpenKey === item.key ? (
                                      <>
                                        {SNOOZE_PRESET_DAYS.map((d) => (
                                          <Button
                                            key={d}
                                            type="button"
                                            size="sm"
                                            variant="outline"
                                            disabled={itemBusy}
                                            onClick={() => void snooze(item, { days: d })}
                                          >
                                            {tCommon('days', { count: d })}
                                          </Button>
                                        ))}
                                        {customDateAllowed ? (
                                          <CalendarDatePicker
                                            value=""
                                            onChange={(until) => void snooze(item, { until })}
                                            placeholder={t('snoozeDatePlaceholder')}
                                            dialogTitle={t('snoozeUntilTitle')}
                                            minDate={snoozeMinYmd}
                                            maxDate={snoozeMaxYmd ?? undefined}
                                            size="sm"
                                            showIcon={false}
                                            disabled={itemBusy}
                                          />
                                        ) : null}
                                        <Button
                                          type="button"
                                          size="sm"
                                          variant="ghost"
                                          onClick={() => setSnoozeOpenKey(null)}
                                        >
                                          {tCommon('cancel')}
                                        </Button>
                                      </>
                                    ) : (
                                      <Button
                                        type="button"
                                        size="sm"
                                        variant="ghost"
                                        className="h-8 px-2 text-muted-foreground"
                                        disabled={itemBusy}
                                        onClick={() => setSnoozeOpenKey(item.key)}
                                      >
                                        <Clock className="h-3.5 w-3.5 mr-1" />
                                        {t('later')}
                                      </Button>
                                    )
                                  ) : null}
                                </div>
                              ) : null}
                            </CardContent>
                          </Card>
                        </li>
                      )
                    })}
                  </ul>
                  {feed.badgeCount > items.length ? (
                    <p className="text-xs text-muted-foreground">
                      {t('moreInAreas', { count: feed.badgeCount - items.length })}
                    </p>
                  ) : null}
                </section>
              ) : (
                <BrandEmptyState
                  className="py-10"
                  illustration={
                    <SuccessEmptyIllustration className={EMPTY_ILLUSTRATION_CLASS} />
                  }
                  title={t('allDoneTitle')}
                  description={
                    <>
                      {feed.vacationTile
                        ? t('nextVacation', { titel: feed.vacationTile.titel })
                        : t('noOpenTasks')}
                      {feed.snoozedCount > 0 ? (
                        <span className="mt-2 block">
                          <SnoozedCountToggle
                            count={feed.snoozedCount}
                            showSnoozed={showSnoozed}
                            onToggle={() => setShowSnoozed((v) => !v)}
                          />
                        </span>
                      ) : null}
                    </>
                  }
                />
              )}

              {showSnoozed && snoozedItems.length > 0 ? (
                <section className="space-y-2">
                  <div className="flex items-baseline justify-between gap-2">
                    <h3 className="text-sm font-medium tracking-wide text-muted-foreground">
                      {t('snoozed.heading')}
                    </h3>
                    {items.length === 0 ? (
                      <SnoozedCountToggle
                        count={feed.snoozedCount}
                        showSnoozed={showSnoozed}
                        onToggle={() => setShowSnoozed((v) => !v)}
                      />
                    ) : null}
                  </div>
                  <ul className="space-y-2">
                    {snoozedItems.map((item: SnoozedAttentionItem) => {
                      const meta = KIND_META[item.kind] ?? { labelKey: 'hinweis' as const, icon: 'info' }
                      const danger =
                        item.kind === 'wartung_sicherheit' ||
                        item.kind === 'packing_weight' ||
                        item.verbrauchAmpel === 'kritisch'
                      return (
                        <li key={item.key}>
                          <Card
                            className={cn(
                              'opacity-70',
                              danger && 'border-destructive/40'
                            )}
                          >
                            <CardContent className="p-3">
                              <Link
                                href={item.href}
                                className="flex items-start gap-3 min-w-0 w-full text-left"
                              >
                                <BrandIconWell
                                  icon={meta.icon}
                                  danger={danger}
                                  className="mt-0.5"
                                />
                                <div className="min-w-0 flex-1">
                                  <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                                    {t(`kind.${meta.labelKey}`)}
                                  </p>
                                  <p className="font-medium text-sm text-brand-heading leading-snug">
                                    {item.title}
                                  </p>
                                  <p className="text-xs text-muted-foreground mt-0.5">
                                    {item.reason}
                                  </p>
                                  <p className="text-xs text-muted-foreground mt-1">
                                    {t('snoozed.until', { date: formatCalendarDateDe(item.snoozedUntil) })}
                                  </p>
                                </div>
                              </Link>
                            </CardContent>
                          </Card>
                        </li>
                      )
                    })}
                  </ul>
                </section>
              ) : null}

              <nav className="flex flex-wrap gap-2 pb-8">
                {feed.quickLinks.map((link) => (
                  <Button
                    key={link.href}
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => router.push(link.href)}
                  >
                    {link.label}
                  </Button>
                ))}
              </nav>
            </>
          ) : null}
    </PageShell>
  )
}

/** Attention-Feed laden (Position optional); bei Fehler den zuletzt gespeicherten Feed. */
async function loadAttentionFeed(position: GeoPoint | null): Promise<AttentionFeed> {
  try {
    const res = await fetch(`/api/attention${attentionCoordsQuery(position).replace(/^&/, '?')}`, {
      cache: 'no-store',
    })
    const json = (await res.json()) as ApiResponse<AttentionFeed>
    if (json.success && json.data) {
      // Offline-Kopie nicht abwarten – eine blockierte IndexedDB darf die Anzeige nicht aufhalten
      void cacheAttentionFeed(json.data).catch(() => {})
      notifyAttentionChanged(json.data.badgeCount)
      return json.data
    }
    throw new Error(apiFehlertext(json) || 'Laden fehlgeschlagen')
  } catch (e) {
    const cached = await mitFrist(getCachedAttentionFeed().catch(() => null), OFFLINE_FRIST_MS, null)
    if (cached) {
      notifyAttentionChanged(cached.badgeCount)
      return cached
    }
    throw e instanceof Error ? e : new Error('Laden fehlgeschlagen')
  }
}

export function HeuteHub() {
  return <HeuteHubContent />
}
