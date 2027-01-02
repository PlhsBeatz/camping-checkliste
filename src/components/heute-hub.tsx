'use client'

import { apiFehlertext } from '@/lib/api-fehlertext'
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import dynamic from 'next/dynamic'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { AlertTriangle, Clock } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { PageShell } from '@/components/page-shell'
import { KopfzeileSkeleton } from '@/components/list-skeleton'
import { PageHeader } from '@/components/page-header'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { BrandEmptyState } from '@/components/brand-empty-state'
import {
  EMPTY_ILLUSTRATION_CLASS,
  SuccessEmptyIllustration,
} from '@/components/brand-empty-illustrations'
import { cn } from '@/lib/utils'
import type { ApiResponse } from '@/lib/api-types'
import {
  MAX_ATTENTION_ITEMS,
  refreshAttentionFeedForToday,
  type AttentionFeed,
  type AttentionItem,
  type AttentionKind,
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
import { EinklappZeile, ZEILE_ZU_MS } from '@/components/einklapp-zeile'
import { useEinklappListe } from '@/hooks/use-einklapp-liste'
import { BrandIconWell } from '@/components/brand-icon-well'
import { HEUTE_KACHELN, HEUTE_RASTER, HeuteSkeleton } from '@/components/heute/heute-skeleton'
import { PacklisteKachel } from '@/components/heute/packliste-kachel'
import { UrlaubKachel } from '@/components/heute/urlaub-kachel'
import { RastKnopf } from '@/components/heute/rast-knopf'
import { EinrichtungFortsetzen, EinrichtungKarte } from '@/components/heute/einrichtung-karte'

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

/** Titel und eine Zeile mit Bereich und Anlass */
function AufgabeText({ label, item, children }: { label: string; item: AttentionItem; children?: ReactNode }) {
  return (
    <div className="min-w-0 flex-1">
      <p className="text-sm font-semibold leading-snug text-brand-heading">{item.title}</p>
      <p className="mt-0.5 text-[13px] text-muted-foreground">
        {label} · {item.reason}
      </p>
      {children}
    </div>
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

const aufgabenKey = (item: AttentionItem) => item.key

function HeuteHubContent() {
  const router = useRouter()
  const t = useTranslations('heute')
  const tCommon = useTranslations('common')
  const { canAccessConfig, user } = useAuth()
  const einrichtungOffen = !!user?.onboarding_offen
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
    queryFn: () => loadAttentionFeed(positionRef.current, tCommon('loadFailed')),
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
      const neu = { ...json.data, einrichtung: feedRef.current?.einrichtung }
      setFeed(neu)
      // Die Auswahl erst schließen, wenn die Karte weg ist, sonst springt ihre Höhe beim Einklappen
      setTimeout(() => setSnoozeOpenKey((key) => (key === item.key ? null : key)), ZEILE_ZU_MS)
      await cacheAttentionFeed(neu)
      notifyAttentionChanged(json.data.badgeCount)
    } finally {
      setSnoozingKey(null)
    }
  }

  const items =
    feed?.items.filter((item) => item.kind !== 'vacation_next').slice(0, MAX_ATTENTION_ITEMS) ?? []
  const aufgaben = useEinklappListe(items, aufgabenKey, feed ? 'geladen' : 'laedt')
  const snoozedItems = (feed?.snoozedItems ?? []).filter(
    (item) => item.kind !== 'vacation_next'
  )
  const todayYmd = todayInAppTimezone()
  const snoozeMinYmd = addCalendarDays(todayYmd, 1)

  return (
    <PageShell
      rahmen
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
        hilfe="heute"
        title={t('title')}
        subtitle={feed?.headline ?? (loading ? <KopfzeileSkeleton /> : tCommon('emptyValue'))}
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

          <RastKnopf />

          {loading && !feed ? (
            <HeuteSkeleton label={t('loading')} />
          ) : null}

          {error && !feed ? (
            <p className="text-sm text-destructive py-8 text-center">{error}</p>
          ) : null}

          {feed ? (
            <>
              <div className={HEUTE_KACHELN}>
                <UrlaubKachel tile={feed.vacationTile} />
                <PacklisteKachel packing={feed.packing} />
              </div>

              <div className={HEUTE_RASTER}>
                <div className="min-w-0 space-y-6">
                  {einrichtungOffen ? (
                    <EinrichtungFortsetzen />
                  ) : feed.einrichtung ? (
                    <EinrichtungKarte
                      hinweise={feed.einrichtung}
                      onChange={(einrichtung) => {
                        const neu = { ...(feedRef.current ?? feed), einrichtung }
                        setFeed(neu)
                        void cacheAttentionFeed(neu).catch(() => {})
                      }}
                    />
                  ) : null}
                  {aufgaben.length > 0 ? (
                    <section aria-label={t('nowImportant')} className="space-y-3">
                      <div className="flex items-baseline justify-between gap-2">
                        <h2 className="text-base font-bold text-brand-heading">{t('nowImportant')}</h2>
                        <SnoozedCountToggle
                          count={feed.snoozedCount}
                          showSnoozed={showSnoozed}
                          onToggle={() => setShowSnoozed((v) => !v)}
                        />
                      </div>
                      {error ? <p className="text-xs text-destructive">{error}</p> : null}
                      <ul>
                        {aufgaben.map(({ key, item, bewegung }) => {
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
                          const bodyClassName = 'flex items-center gap-3 min-w-0 flex-1 text-left'
                          const body = (
                            <>
                              <BrandIconWell
                                icon={meta.icon}
                                danger={danger}
                              />
                              <AufgabeText label={t(`kind.${meta.labelKey}`)} item={item}>
                                {canAddToPacklist && item.vacationTitel ? (
                                  <p className="text-xs font-medium text-brand-heading mt-1">
                                    {t('packlisteFor', { titel: item.vacationTitel })}
                                  </p>
                                ) : null}
                                {item.risk ? (
                                  <p className="text-xs text-destructive mt-1 flex items-start gap-1">
                                    <AlertTriangle className="h-3 w-3 mt-0.5 shrink-0" />
                                    {item.risk}
                                  </p>
                                ) : null}
                              </AufgabeText>
                            </>
                          )
                          return (
                            <li key={key}>
                              <EinklappZeile bewegung={bewegung}>
                                <Card className={cn('mb-2', danger && 'border-destructive/40')}>
                                  <CardContent className="p-3 space-y-2">
                                    <div className="flex items-center gap-2">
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
                                        <Link href={item.href} prefetch={false} className={bodyClassName}>
                                          {body}
                                        </Link>
                                      )}
                                      {item.snoozeAllowed && snoozeOpenKey !== item.key ? (
                                        <Button
                                          type="button"
                                          size="sm"
                                          variant="ghost"
                                          className="-mr-1 shrink-0 px-2 text-muted-foreground"
                                          disabled={itemBusy}
                                          onClick={() => setSnoozeOpenKey(item.key)}
                                        >
                                          <Clock className="mr-1 h-3.5 w-3.5" aria-hidden />
                                          {t('later')}
                                        </Button>
                                      ) : null}
                                    </div>
                                    {canAddToPacklist || canPromoteTemp || snoozeOpenKey === item.key ? (
                                      <div className="pl-11 flex flex-wrap gap-1.5 items-center">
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
                                        {snoozeOpenKey === item.key ? (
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
                                        ) : null}
                                      </div>
                                    ) : null}
                                  </CardContent>
                                </Card>
                              </EinklappZeile>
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
                  ) : (einrichtungOffen || feed.einrichtung) && feed.snoozedCount === 0 ? null : (
                    <BrandEmptyState
                      className="py-10"
                      illustration={
                        <SuccessEmptyIllustration className={EMPTY_ILLUSTRATION_CLASS} />
                      }
                      title={t('allDoneTitle')}
                      description={
                        <>
                          {t('noOpenTasks')}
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
                    <section aria-label={t('snoozed.heading')} className="space-y-3">
                      <div className="flex items-baseline justify-between gap-2">
                        <h2 className="text-base font-bold text-brand-heading">{t('snoozed.heading')}</h2>
                        {aufgaben.length === 0 ? (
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
                                    prefetch={false}
                                    className="flex items-center gap-3 min-w-0 w-full text-left"
                                  >
                                    <BrandIconWell
                                      icon={meta.icon}
                                      danger={danger}
                                    />
                                    <AufgabeText label={t(`kind.${meta.labelKey}`)} item={item}>
                                      <p className="text-xs text-muted-foreground mt-1">
                                        {t('snoozed.until', { date: formatCalendarDateDe(item.snoozedUntil) })}
                                      </p>
                                    </AufgabeText>
                                  </Link>
                                </CardContent>
                              </Card>
                            </li>
                          )
                        })}
                      </ul>
                    </section>
                  ) : null}
                </div>

                <div className="min-w-0 space-y-4">
                  {feed.travelNav ? <HeuteTravelNav nav={feed.travelNav} /> : null}
                  <nav aria-label={t('quickLinks')} className="flex flex-wrap gap-2">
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
                </div>
              </div>
            </>
          ) : null}
    </PageShell>
  )
}

/** Attention-Feed laden (Position optional); bei Fehler den zuletzt gespeicherten Feed. */
async function loadAttentionFeed(position: GeoPoint | null, fehlertext: string): Promise<AttentionFeed> {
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
    throw new Error(apiFehlertext(json) || fehlertext)
  } catch (e) {
    const cached = await mitFrist(getCachedAttentionFeed().catch(() => null), OFFLINE_FRIST_MS, null)
    if (cached) {
      notifyAttentionChanged(cached.badgeCount)
      return cached
    }
    throw e instanceof Error ? e : new Error(fehlertext)
  }
}

export function HeuteHub() {
  return <HeuteHubContent />
}
