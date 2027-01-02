'use client'

import { apiFehlertext } from '@/lib/api-fehlertext'
import { useAuth, useModulAktiv } from '@/components/auth-provider'
import { notifyVacationSearchParamChanged } from '@/hooks/use-vacation-search-param'
import { useParams, useRouter, useSearchParams } from 'next/navigation'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { useTranslations } from 'next-intl'
import { Aufklappen } from '@/components/aufklappen'
import { Button } from '@/components/ui/button'
import { PageShell } from '@/components/page-shell'
import { PageHeader } from '@/components/page-header'
import { BackLink } from '@/components/back-link'
import { URLAUB_DETAIL_RASTER, UrlaubDetailSkeleton } from '@/components/urlaub-detail/urlaub-detail-skeleton'
import {
  LazyBookingImportDialog as BookingImportDialog,
  LazyVacationEditModal as VacationEditModal,
} from '@/components/lazy-dialogs'
import { UrlaubOverviewMap } from '@/components/urlaub-overview-map'
import { ArrowLeft, ChevronLeft, ChevronRight, MailPlus, MoreVertical, Pencil, Trash2 } from 'lucide-react'
import type { ApiResponse } from '@/lib/api-types'
import type { Rastplatz, Vacation, VacationCampingStay } from '@/lib/db/types'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { useQueryClient } from '@tanstack/react-query'
import { queryKeys } from '@/lib/query-keys'
import { useAppCalendarDay } from '@/hooks/use-app-calendar-day'
import { useIsLgUp } from '@/hooks/use-media-query'
import { useAdaptiveStickyTop } from '@/hooks/use-adaptive-sticky-top'
import { useBookingImportBadge } from '@/components/booking-import-badge-provider'
import {
  EMPTY_VACATION_DETAIL,
  useVacationDetail,
  type VacationDetail,
} from '@/hooks/use-vacation-detail'
import { useVacationTravelPlan } from '@/hooks/use-vacation-travel-plan'
import { buildTravelTimeline, findFocusStayId, type TimelineItem } from '@/lib/travel-timeline'
import { getRastplaetzeAlongSegment } from '@/lib/maps-export'
import { formatVacationDateRange } from '@/lib/stay-format'
import { TravelTimeline } from '@/components/travel-timeline'
import { TripSummaryCard } from '@/components/trip-summary-card'
import { LegDetailView } from '@/components/leg-detail-view'
import {
  StayDetailView,
  resolveStayTab,
  stayHasWeather,
  type StayTab,
} from '@/components/stay-detail-view'

const STATION_PREFIX = 'station:'
const LEG_PREFIX = 'abschnitt:'
/** Abstand der Detailspalte unter der Sticky-Kopfzeile (px) */
const ASIDE_STICKY_TOP = 112

type LegItem = Extract<TimelineItem, { kind: 'leg' }>

function toMapRast(list: Rastplatz[]) {
  return list
    .filter((r) => r.lat != null && r.lng != null)
    .map((r) => ({ id: r.id, lat: r.lat!, lng: r.lng!, name: r.name, bewertung: r.bewertung }))
}

/** ‹ › zwischen den Stationen */
function StationPager({
  prev,
  next,
  onSelect,
}: {
  prev: VacationCampingStay | undefined
  next: VacationCampingStay | undefined
  onSelect: (stayId: string) => void
}) {
  const t = useTranslations('urlaube.detail')
  return (
    <div className="flex items-center">
      <Button
        type="button"
        variant="ghost"
        size="icon"
        disabled={!prev}
        onClick={() => prev && onSelect(prev.id)}
        aria-label={t('vorherigeStation')}
      >
        <ChevronLeft className="h-5 w-5" />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        disabled={!next}
        onClick={() => next && onSelect(next.id)}
        aria-label={t('naechsteStation')}
      >
        <ChevronRight className="h-5 w-5" />
      </Button>
    </div>
  )
}

export default function UrlaubDetailPage() {
  const t = useTranslations('urlaube.detail')
  const tArt = useTranslations('reiseplan.abschnittsart')
  const tc = useTranslations('common')
  const params = useParams()
  const id = typeof params.id === 'string' ? params.id : ''
  const router = useRouter()
  const searchParams = useSearchParams()
  const { user, loading, canAccessConfig } = useAuth()
  const buchungsimportAn = useModulAktiv('buchungsimport')
  const queryClient = useQueryClient()
  const today = useAppCalendarDay()
  const isDesktop = useIsLgUp()

  const detailQuery = useVacationDetail(id)
  const detail = detailQuery.data ?? EMPTY_VACATION_DETAIL
  const { vacation, mitreisende, campingplaetze, stays, stayEmails } = detail
  const loadError = detail.error

  const [deleteBusy, setDeleteBusy] = useState(false)
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false)
  const [editOpen, setEditOpen] = useState(false)
  const [bookingImportOpen, setBookingImportOpen] = useState(false)
  const [mapOpen, setMapOpen] = useState(false)
  // Desktop-Detailspalte: mitlaufend, aber ohne eigene Scrollleiste (siehe useAdaptiveStickyTop)
  const [asideEl, setAsideEl] = useState<HTMLElement | null>(null)
  const asideTop = useAdaptiveStickyTop(asideEl, ASIDE_STICKY_TOP)
  const bookingImportCount = useBookingImportBadge()

  const refetchDetail = detailQuery.refetch
  const load = useCallback(async () => {
    if (!id) return
    await refetchDetail()
  }, [id, refetchDetail])

  useEffect(() => {
    if (!loading && !user) router.replace('/login')
  }, [loading, user, router])

  const plan = useVacationTravelPlan({ userId: user?.id, vacation, stays, campingplaetze })
  const { sortedStays, homeCoords, routeForSegment } = plan

  const timeline = useMemo(
    () =>
      vacation
        ? buildTravelTimeline({
            vacation,
            stays: sortedStays,
            travelSegments: plan.travelSegments,
            returnSegment: plan.returnHomeSegment,
            phases: plan.travelLegPhases,
            today,
          })
        : [],
    [vacation, sortedStays, plan.travelSegments, plan.returnHomeSegment, plan.travelLegPhases, today]
  )

  const totalKm = useMemo(() => {
    let sum = 0
    let known = false
    for (const item of timeline) {
      if (item.kind !== 'leg') continue
      const route = routeForSegment(item.segment)
      if (route) {
        sum += route.distanceKm
        known = true
      }
    }
    return known ? sum : null
  }, [timeline, routeForSegment])

  const placesCount = useMemo(
    () => new Set(sortedStays.map((s) => s.campingplatz.id)).size,
    [sortedStays]
  )

  // ── Auswahl über die URL: ?auswahl=station:<stayId>&tab=… bzw. ?auswahl=abschnitt:<segmentId> ──
  const basePath = `/urlaube/${id}`
  const auswahl = searchParams.get('auswahl')
  const requestedStayId = auswahl?.startsWith(STATION_PREFIX) ? auswahl.slice(STATION_PREFIX.length) : null
  const requestedLegId = auswahl?.startsWith(LEG_PREFIX) ? auswahl.slice(LEG_PREFIX.length) : null

  const selectedLeg: LegItem | null = requestedLegId
    ? ((timeline.find((i) => i.kind === 'leg' && i.segment.id === requestedLegId) as LegItem | undefined) ??
      null)
    : null

  // Desktop zeigt immer etwas im Detailbereich: ohne Auswahl die laufende/nächste Station
  const fallbackStayId =
    isDesktop && !selectedLeg && sortedStays.length > 0
      ? (findFocusStayId(sortedStays, today) ?? sortedStays[0]!.id)
      : null
  const stayIdForView = requestedStayId ?? fallbackStayId
  const selectedIndex = stayIdForView ? sortedStays.findIndex((s) => s.id === stayIdForView) : -1
  const selectedStay = !selectedLeg && selectedIndex >= 0 ? sortedStays[selectedIndex]! : null
  const selectedTab: StayTab | null = selectedStay
    ? resolveStayTab(searchParams.get('tab'), stayHasWeather(selectedStay, today))
    : null
  const selectedKey = selectedLeg
    ? `${LEG_PREFIX}${selectedLeg.segment.id}`
    : selectedStay
      ? `${STATION_PREFIX}${selectedStay.id}`
      : null

  const stationHref = useCallback(
    (stayId: string, tab?: StayTab) =>
      `${basePath}?auswahl=${STATION_PREFIX}${encodeURIComponent(stayId)}${tab ? `&tab=${tab}` : ''}`,
    [basePath]
  )
  const legHref = useCallback(
    (segmentId: string) => `${basePath}?auswahl=${LEG_PREFIX}${encodeURIComponent(segmentId)}`,
    [basePath]
  )

  /** Mobil: Station aus dem Reiseplan geöffnet → Zurück per Browser-History (Scrollposition bleibt). */
  const openedFromPlanRef = useRef(false)
  const planScrollYRef = useRef<number | null>(null)

  const handleStationOpen = useCallback(() => {
    if (isDesktop) return
    openedFromPlanRef.current = true
    planScrollYRef.current = window.scrollY
  }, [isDesktop])

  const backToPlan = useCallback(() => {
    if (openedFromPlanRef.current) {
      openedFromPlanRef.current = false
      router.back()
    } else {
      router.replace(basePath)
    }
  }, [router, basePath])

  const mobileDetailOpen = !isDesktop && (requestedStayId != null || requestedLegId != null)
  useEffect(() => {
    if (mobileDetailOpen || planScrollYRef.current == null) return
    const y = planScrollYRef.current
    planScrollYRef.current = null
    requestAnimationFrame(() => window.scrollTo(0, y))
  }, [mobileDetailOpen])

  const openPackliste = useCallback(() => {
    if (!vacation) return
    sessionStorage.setItem('packlistVacationId', vacation.id)
    router.push(`/packliste?vacation=${vacation.id}`)
    notifyVacationSearchParamChanged()
  }, [router, vacation])

  // Rastplätze und Hervorhebung des gewählten Abschnitts
  const selectedLegAlong = useMemo(() => {
    if (!selectedLeg) return []
    const seg = selectedLeg.segment
    return (
      plan.rastplaetzeBySegmentId.get(seg.id) ??
      getRastplaetzeAlongSegment(seg, plan.rastplaetze, plan.segmentRouteMatchBySegmentId.get(seg.id))
    )
  }, [selectedLeg, plan.rastplaetzeBySegmentId, plan.rastplaetze, plan.segmentRouteMatchBySegmentId])

  const mapRast = useMemo(() => {
    const byId = new Map<string, Rastplatz>()
    for (const r of [...plan.mapVisibleRastplaetze, ...selectedLegAlong]) byId.set(r.id, r)
    return toMapRast([...byId.values()])
  }, [plan.mapVisibleRastplaetze, selectedLegAlong])

  const legHighlight = useMemo(() => {
    if (!selectedLeg) return { polylines: undefined, focus: undefined }
    const seg = selectedLeg.segment
    const match = plan.segmentRouteMatchBySegmentId.get(seg.id)
    return {
      polylines: match?.encodedPolyline ? [match.encodedPolyline] : undefined,
      focus: [
        { lat: seg.from.lat, lng: seg.from.lng },
        { lat: seg.to.lat, lng: seg.to.lng },
      ],
    }
  }, [selectedLeg, plan.segmentRouteMatchBySegmentId])

  const executeDelete = async () => {
    if (!vacation) return
    setDeleteBusy(true)
    try {
      const res = await fetch(`/api/vacations?id=${vacation.id}`, { method: 'DELETE' })
      const data = (await res.json()) as ApiResponse<boolean>
      if (!data.success) {
        toast.error(t('loeschenFehler'), { description: apiFehlertext(data) })
      } else {
        queryClient.setQueryData<Vacation[]>(queryKeys.vacations.list, (prev) =>
          prev?.filter((v) => v.id !== vacation.id)
        )
        router.push('/urlaube')
      }
    } catch {
      toast.error(t('loeschenFehler'))
    } finally {
      setDeleteBusy(false)
      setShowDeleteConfirm(false)
    }
  }

  if (!id) return null

  const mapAvailable = plan.mapCampingplaetze.length > 0 || homeCoords != null
  const prevStay = selectedIndex > 0 ? sortedStays[selectedIndex - 1] : undefined
  const nextStay = selectedIndex >= 0 ? sortedStays[selectedIndex + 1] : undefined

  const renderMap = (opts: { highlight: boolean }) =>
    vacation && mapAvailable ? (
      <UrlaubOverviewMap
        home={homeCoords}
        campingplaetze={plan.mapCampingplaetze}
        rastplaetze={opts.highlight ? mapRast : toMapRast(plan.mapVisibleRastplaetze)}
        routePolylines={plan.mapRoutePolylines}
        title={vacation.titel}
        highlightCampingplatzId={opts.highlight ? (selectedStay?.campingplatz.id ?? null) : null}
        highlightRoutePolylines={opts.highlight ? legHighlight.polylines : undefined}
        focusPoints={opts.highlight ? legHighlight.focus : undefined}
      />
    ) : null

  const renderStayDetail = (stay: VacationCampingStay, tab: StayTab, replaceOnTab: boolean) => (
    <StayDetailView
      key={stay.id}
      stay={stay}
      emails={stayEmails[stay.id] ?? []}
      canEdit={canAccessConfig}
      today={today}
      tab={tab}
      onTabChange={(t) =>
        replaceOnTab
          ? router.replace(stationHref(stay.id, t), { scroll: false })
          : router.push(stationHref(stay.id, t), { scroll: false })
      }
      onSaved={() => void load()}
    />
  )

  const renderLegDetail = (leg: LegItem) => (
    <LegDetailView
      segment={leg.segment}
      legType={leg.legType}
      date={leg.date}
      route={routeForSegment(leg.segment)}
      rastplaetze={plan.rastplaetze}
      alongRoute={selectedLegAlong}
      routeMatch={plan.segmentRouteMatchBySegmentId.get(leg.segment.id)}
    />
  )

  const dialogs = (
    <>
      {vacation && (
        <VacationEditModal
          open={editOpen}
          onOpenChange={setEditOpen}
          vacationId={vacation.id}
          onSaved={({ vacation: saved, campingplaetze: savedCamping }) => {
            // Sofort anzeigen, danach vollständig (Aufenthalte, E-Mails) nachladen
            queryClient.setQueryData<VacationDetail>(queryKeys.vacations.detail(id), (prev) => ({
              ...(prev ?? EMPTY_VACATION_DETAIL),
              vacation: saved,
              campingplaetze: savedCamping,
              error: null,
            }))
            void queryClient.invalidateQueries({ queryKey: queryKeys.vacations.list })
            void load()
          }}
        />
      )}
      {vacation && canAccessConfig && (
        <BookingImportDialog
          open={bookingImportOpen}
          onOpenChange={setBookingImportOpen}
          initialUrlaubId={vacation.id}
          pendingCount={bookingImportCount}
          onConfirmed={() => void load()}
        />
      )}
      <ConfirmDialog
        open={showDeleteConfirm}
        onOpenChange={setShowDeleteConfirm}
        title={t('loeschenTitel')}
        description={t('loeschenFrage', { name: vacation?.titel ?? '' })}
        onConfirm={executeDelete}
        isLoading={deleteBusy}
      />
    </>
  )

  const backButton = (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      className="shrink-0"
      onClick={backToPlan}
      aria-label={t('zurueckZumPlan')}
    >
      <ArrowLeft className="h-5 w-5" />
    </Button>
  )

  // ── Mobil: Station als eigene Seite ──
  if (!isDesktop && vacation && selectedStay && selectedTab && requestedStayId) {
    return (
      <PageShell rahmen containerClassName="space-y-6" afterContent={dialogs}>
        <PageHeader
          title={selectedStay.campingplatz.name}
          subtitle={`${t('station', { index: selectedIndex + 1, total: sortedStays.length })} · ${vacation.titel}`}
          leading={backButton}
          actions={
            sortedStays.length > 1 ? (
              <StationPager
                prev={prevStay}
                next={nextStay}
                onSelect={(sid) => router.replace(stationHref(sid, selectedTab))}
              />
            ) : null
          }
        />
        {renderStayDetail(selectedStay, selectedTab, true)}
      </PageShell>
    )
  }

  // ── Mobil: Fahrtabschnitt als eigene Seite (z. B. aus einem Desktop-Link) ──
  if (!isDesktop && vacation && selectedLeg) {
    return (
      <PageShell rahmen containerClassName="space-y-6" afterContent={dialogs}>
        <PageHeader
          title={tArt(selectedLeg.legType)}
          subtitle={vacation.titel}
          leading={backButton}
        />
        {renderMap({ highlight: true })}
        {renderLegDetail(selectedLeg)}
      </PageShell>
    )
  }

  const header = (
    <PageHeader
      hilfe="reiseplan"
      title={vacation?.titel ?? t('urlaub')}
      leading={<BackLink href="/urlaube" variant="icon" label={t('zurListe')} className="-mx-1.5" />}
      subtitle={vacation ? formatVacationDateRange(vacation.startdatum, vacation.enddatum) : '—'}
      actions={
        canAccessConfig && vacation ? (
          <DropdownMenu modal={false}>
            <DropdownMenuTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-9 w-9 shrink-0 rounded-full border-0 bg-transparent text-foreground shadow-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-primary/30"
                aria-label={tc('moreActions')}
              >
                <MoreVertical className="h-5 w-5" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="z-30 min-w-[10rem]">
              <DropdownMenuItem className="cursor-pointer gap-2" onClick={() => setEditOpen(true)}>
                <Pencil className="h-4 w-4" />
                {tc('edit')}
              </DropdownMenuItem>
              {buchungsimportAn && (
                <DropdownMenuItem className="cursor-pointer gap-2" onClick={() => setBookingImportOpen(true)}>
                  <MailPlus className="h-4 w-4" />
                  {t('buchungImportieren')}
                  {bookingImportCount > 0 ? ` (${bookingImportCount})` : ''}
                </DropdownMenuItem>
              )}
              <DropdownMenuSeparator />
              <DropdownMenuItem
                className="cursor-pointer gap-2 text-destructive focus:text-destructive"
                onClick={() => setShowDeleteConfirm(true)}
              >
                <Trash2 className="h-4 w-4" />
                {tc('delete')}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null
      }
    />
  )

  const planColumn = vacation ? (
    <>
      <TripSummaryCard
        vacation={vacation}
        today={today}
        placesCount={placesCount}
        totalKm={totalKm}
        mitreisende={mitreisende}
        onOpenPackliste={openPackliste}
        mapOpen={mapOpen}
        onToggleMap={() => setMapOpen((o) => !o)}
        // Desktop: Karte steht dauerhaft im Detailbereich
        mapAvailable={mapAvailable && !isDesktop}
      />

      <Aufklappen offen={!isDesktop && mapOpen && mapAvailable}>
        <div id="urlaub-karte">{renderMap({ highlight: false })}</div>
      </Aufklappen>

      <section aria-labelledby="reiseplan-heading" className="space-y-3">
        <h2 id="reiseplan-heading" className="text-sm font-semibold text-brand-heading">
          {t('reiseplan')}
        </h2>
        {timeline.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {t('keineCampingplaetze')}
            {canAccessConfig && ` ${t('bearbeitenHinweis')}`}
          </p>
        ) : (
          <TravelTimeline
            items={timeline}
            hasHome={homeCoords != null}
            plan={plan}
            today={today}
            stationHref={(stayId) => stationHref(stayId)}
            onStationOpen={handleStationOpen}
            legHref={isDesktop ? legHref : undefined}
            selectedKey={isDesktop ? selectedKey : null}
            linkScroll={!isDesktop}
          />
        )}
      </section>
    </>
  ) : null

  // ── Desktop: Liste links, Karte + Detail rechts ──
  if (isDesktop && vacation && (selectedStay || selectedLeg || mapAvailable)) {
    return (
      <PageShell rahmen containerClassName="space-y-6" afterContent={dialogs}>
        {header}
        <div className={URLAUB_DETAIL_RASTER}>
          <div className="min-w-0 space-y-4">{planColumn}</div>
          <aside
            ref={setAsideEl}
            className="sticky min-w-0 space-y-4"
            style={{ top: asideTop }}
            aria-label={t('auswahlDetails')}
          >
            {renderMap({ highlight: true })}
            {selectedStay && selectedTab && (
              <div className="rounded-xl border border-subtle bg-card p-5 shadow-sm space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="truncate text-lg font-semibold text-brand-heading">
                      {selectedStay.campingplatz.name}
                    </h2>
                    <p className="text-sm text-muted-foreground">
                      {t('station', { index: selectedIndex + 1, total: sortedStays.length })}
                    </p>
                  </div>
                  {sortedStays.length > 1 && (
                    <StationPager
                      prev={prevStay}
                      next={nextStay}
                      onSelect={(sid) => router.push(stationHref(sid, selectedTab), { scroll: false })}
                    />
                  )}
                </div>
                {renderStayDetail(selectedStay, selectedTab, true)}
              </div>
            )}
            {selectedLeg && (
              <div className="rounded-xl border border-subtle bg-card p-5 shadow-sm">
                {renderLegDetail(selectedLeg)}
              </div>
            )}
          </aside>
        </div>
      </PageShell>
    )
  }

  // ── Reiseplan (mobil bzw. ohne Detailbereich) ──
  return (
    <PageShell rahmen containerClassName="space-y-6" afterContent={dialogs}>
      {header}

      {loadError && (
        <div className="rounded-lg border border-destructive/50 bg-destructive/10 p-4 text-sm">{loadError}</div>
      )}

      {!vacation && !loadError && <UrlaubDetailSkeleton label={t('laden')} />}

      {planColumn && <div className="space-y-4">{planColumn}</div>}
    </PageShell>
  )
}
