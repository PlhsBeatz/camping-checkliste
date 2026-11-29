'use client'

import { useAuth } from '@/components/auth-provider'
import { notifyVacationSearchParamChanged } from '@/hooks/use-vacation-search-param'
import { useParams, useRouter, useSearchParams } from 'next/navigation'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { PageShell } from '@/components/page-shell'
import { PageHeader } from '@/components/page-header'
import { BackLink } from '@/components/back-link'
import { ListSkeleton } from '@/components/list-skeleton'
import {
  LazyBookingImportDialog as BookingImportDialog,
  LazyVacationEditModal as VacationEditModal,
} from '@/components/lazy-dialogs'
import { UrlaubOverviewMap } from '@/components/urlaub-overview-map'
import { ArrowLeft, ChevronLeft, ChevronRight, MailPlus, MoreVertical, Pencil, Trash2 } from 'lucide-react'
import type { ApiResponse } from '@/lib/api-types'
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
import { useBookingImportBadge } from '@/components/booking-import-badge-provider'
import {
  EMPTY_VACATION_DETAIL,
  useVacationDetail,
  type VacationDetail,
} from '@/hooks/use-vacation-detail'
import { useVacationTravelPlan } from '@/hooks/use-vacation-travel-plan'
import { buildTravelTimeline } from '@/lib/travel-timeline'
import { formatVacationDateRange } from '@/lib/stay-format'
import { TravelTimeline } from '@/components/travel-timeline'
import { TripSummaryCard } from '@/components/trip-summary-card'
import {
  StayDetailView,
  resolveStayTab,
  stayHasWeather,
  type StayTab,
} from '@/components/stay-detail-view'

const STATION_PREFIX = 'station:'

export default function UrlaubDetailPage() {
  const params = useParams()
  const id = typeof params.id === 'string' ? params.id : ''
  const router = useRouter()
  const searchParams = useSearchParams()
  const { user, loading, canAccessConfig } = useAuth()
  const queryClient = useQueryClient()
  const today = useAppCalendarDay()

  const detailQuery = useVacationDetail(id)
  const detail = detailQuery.data ?? EMPTY_VACATION_DETAIL
  const { vacation, mitreisende, campingplaetze, stays, stayEmails } = detail
  const loadError = detail.error

  const [deleteBusy, setDeleteBusy] = useState(false)
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false)
  const [editOpen, setEditOpen] = useState(false)
  const [bookingImportOpen, setBookingImportOpen] = useState(false)
  const [mapOpen, setMapOpen] = useState(false)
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

  // ── Auswahl über die URL: ?auswahl=station:<stayId>&tab=wetter|buchung|emails ──
  const basePath = `/urlaube/${id}`
  const auswahl = searchParams.get('auswahl')
  const selectedStayId = auswahl?.startsWith(STATION_PREFIX) ? auswahl.slice(STATION_PREFIX.length) : null
  const selectedIndex = selectedStayId ? sortedStays.findIndex((s) => s.id === selectedStayId) : -1
  const selectedStay = selectedIndex >= 0 ? sortedStays[selectedIndex]! : null
  const selectedTab: StayTab | null = selectedStay
    ? resolveStayTab(searchParams.get('tab'), stayHasWeather(selectedStay, today))
    : null

  const stationHref = useCallback(
    (stayId: string, tab?: StayTab) =>
      `${basePath}?auswahl=${STATION_PREFIX}${encodeURIComponent(stayId)}${tab ? `&tab=${tab}` : ''}`,
    [basePath]
  )

  /** Station aus dem Reiseplan geöffnet → Zurück per Browser-History (Scrollposition bleibt). */
  const openedFromPlanRef = useRef(false)
  const planScrollYRef = useRef<number | null>(null)

  const handleStationOpen = useCallback(() => {
    openedFromPlanRef.current = true
    planScrollYRef.current = window.scrollY
  }, [])

  const backToPlan = useCallback(() => {
    if (openedFromPlanRef.current) {
      openedFromPlanRef.current = false
      router.back()
    } else {
      router.replace(basePath)
    }
  }, [router, basePath])

  useEffect(() => {
    if (selectedStay || planScrollYRef.current == null) return
    const y = planScrollYRef.current
    planScrollYRef.current = null
    requestAnimationFrame(() => window.scrollTo(0, y))
  }, [selectedStay])

  const openPackliste = useCallback(() => {
    if (!vacation) return
    sessionStorage.setItem('packlistVacationId', vacation.id)
    router.push(`/packliste?vacation=${vacation.id}`)
    notifyVacationSearchParamChanged()
  }, [router, vacation])

  const executeDelete = async () => {
    if (!vacation) return
    setDeleteBusy(true)
    try {
      const res = await fetch(`/api/vacations?id=${vacation.id}`, { method: 'DELETE' })
      const data = (await res.json()) as ApiResponse<boolean>
      if (!data.success) {
        alert('Fehler beim Löschen: ' + (data.error ?? 'Unbekannt'))
      } else {
        router.push('/urlaube')
      }
    } catch {
      alert('Fehler beim Löschen des Urlaubs.')
    } finally {
      setDeleteBusy(false)
      setShowDeleteConfirm(false)
    }
  }

  if (!id) return null

  const mapAvailable = plan.mapCampingplaetze.length > 0 || homeCoords != null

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
        title="Urlaub löschen"
        description="Möchten Sie diesen Urlaub wirklich löschen? Die zugehörige Packliste wird ebenfalls entfernt."
        onConfirm={executeDelete}
        isLoading={deleteBusy}
      />
    </>
  )

  // ── Station ──
  if (vacation && selectedStay && selectedTab) {
    const prev = sortedStays[selectedIndex - 1]
    const next = sortedStays[selectedIndex + 1]
    return (
      <PageShell containerClassName="space-y-4">
        <PageHeader
          title={selectedStay.campingplatz.name}
          subtitle={`Station ${selectedIndex + 1} von ${sortedStays.length} · ${vacation.titel}`}
          leading={
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="shrink-0"
              onClick={backToPlan}
              aria-label="Zurück zum Reiseplan"
            >
              <ArrowLeft className="h-5 w-5" />
            </Button>
          }
          actions={
            sortedStays.length > 1 ? (
              <div className="flex items-center">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  disabled={!prev}
                  onClick={() => prev && router.replace(stationHref(prev.id, selectedTab))}
                  aria-label="Vorherige Station"
                >
                  <ChevronLeft className="h-5 w-5" />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  disabled={!next}
                  onClick={() => next && router.replace(stationHref(next.id, selectedTab))}
                  aria-label="Nächste Station"
                >
                  <ChevronRight className="h-5 w-5" />
                </Button>
              </div>
            ) : null
          }
        />
        <StayDetailView
          key={selectedStay.id}
          stay={selectedStay}
          emails={stayEmails[selectedStay.id] ?? []}
          canEdit={canAccessConfig}
          today={today}
          tab={selectedTab}
          onTabChange={(tab) => router.replace(stationHref(selectedStay.id, tab), { scroll: false })}
          onSaved={() => void load()}
        />
        {dialogs}
      </PageShell>
    )
  }

  // ── Reiseplan ──
  return (
    <PageShell containerClassName="space-y-4">
      <PageHeader
        title={vacation?.titel ?? 'Urlaub'}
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
                  aria-label="Weitere Aktionen"
                >
                  <MoreVertical className="h-5 w-5" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="z-30 min-w-[10rem]">
                <DropdownMenuItem className="cursor-pointer gap-2" onClick={() => setEditOpen(true)}>
                  <Pencil className="h-4 w-4" />
                  Bearbeiten
                </DropdownMenuItem>
                <DropdownMenuItem className="cursor-pointer gap-2" onClick={() => setBookingImportOpen(true)}>
                  <MailPlus className="h-4 w-4" />
                  Buchung importieren
                  {bookingImportCount > 0 ? ` (${bookingImportCount})` : ''}
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  className="cursor-pointer gap-2 text-destructive focus:text-destructive"
                  onClick={() => setShowDeleteConfirm(true)}
                >
                  <Trash2 className="h-4 w-4" />
                  Löschen
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          ) : null
        }
      />

      {loadError && (
        <div className="rounded-lg border border-destructive/50 bg-destructive/10 p-4 text-sm">{loadError}</div>
      )}

      {!vacation && !loadError && <ListSkeleton rows={4} thumb label="Reiseplan wird geladen" />}

      {vacation && (
        <>
          <div>
            <BackLink href="/urlaube" visible="always" variant="labeled" label="Zur Liste" />
          </div>

          <TripSummaryCard
            vacation={vacation}
            today={today}
            placesCount={placesCount}
            totalKm={totalKm}
            mitreisende={mitreisende}
            onOpenPackliste={openPackliste}
            mapOpen={mapOpen}
            onToggleMap={() => setMapOpen((o) => !o)}
            mapAvailable={mapAvailable}
          />

          {mapOpen && mapAvailable && (
            <div id="urlaub-karte">
              <UrlaubOverviewMap
                home={homeCoords}
                campingplaetze={plan.mapCampingplaetze}
                rastplaetze={plan.mapVisibleRastplaetze.map((r) => ({
                  id: r.id,
                  lat: r.lat!,
                  lng: r.lng!,
                  name: r.name,
                  bewertung: r.bewertung,
                }))}
                routePolylines={plan.mapRoutePolylines}
                title={vacation.titel}
              />
            </div>
          )}

          <section aria-labelledby="reiseplan-heading" className="space-y-3">
            <h2 id="reiseplan-heading" className="text-sm font-semibold text-brand-heading">
              Reiseplan
            </h2>
            {timeline.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                Noch keine Campingplätze zugeordnet.
                {canAccessConfig && ' Über „Bearbeiten“ (Menü oben) lassen sich Plätze hinzufügen.'}
              </p>
            ) : (
              <TravelTimeline
                items={timeline}
                hasHome={homeCoords != null}
                plan={plan}
                today={today}
                stationHref={(stayId) => stationHref(stayId)}
                onStationOpen={handleStationOpen}
              />
            )}
          </section>
        </>
      )}

      {dialogs}
    </PageShell>
  )
}
