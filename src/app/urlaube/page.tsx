'use client'

import { apiFehlertext } from '@/lib/api-fehlertext'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { PageShell } from '@/components/page-shell'
import { PageHeader } from '@/components/page-header'
import {
  LazyBookingImportDialog as BookingImportDialog,
  LazyVacationEditModal as VacationEditModal,
} from '@/components/lazy-dialogs'
import { BrandEmptyState } from '@/components/brand-empty-state'
import { ListTile } from '@/components/list-tile'
import { BrandFab } from '@/components/brand-fab'
import {
  EMPTY_ILLUSTRATION_CLASS,
  SearchEmptyIllustration,
  VacationEmptyIllustration,
} from '@/components/brand-empty-illustrations'
import {
  Archive,
  MoreVertical,
  Pencil,
  Trash2,
  Route,
  Calendar as CalendarIcon,
  MailPlus,
} from 'lucide-react'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Suspense, useState, useEffect, useRef, useMemo } from 'react'
import { useTranslations } from 'next-intl'
import { Vacation, Campingplatz } from '@/lib/db/types'
import type { ApiResponse } from '@/lib/api-types'
import {
  type CampingplatzRouteInfo,
  cacheEntryToRouteInfo,
  isOverviewRouteComplete,
  mergeCampingplatzRouteInfo,
  OVERVIEW_MAX_ROUTE_API_FETCHES,
  parseCampingplatzRouteApiData,
  recordRouteFetchAttempt,
  routeFetchKey,
  routeInfoToCacheEntry,
  shouldFetchRoute,
} from '@/lib/client-route-info'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { cn } from '@/lib/utils'
import {
  campingplatzListThumbnailSrc,
  firstCampingplatzCoverSrc,
} from '@/lib/campingplatz-photo-url'
import { EntityThumb } from '@/components/entity-thumb'
import { useRouter, useSearchParams } from 'next/navigation'
import {   getCachedRoute } from '@/lib/offline-sync'
import {   cacheRoute } from '@/lib/offline-db'
import { useCampingplaetzeQuery, useVacationsQuery } from '@/hooks/use-stammdaten-queries'
import { useAppCalendarDay } from '@/hooks/use-app-calendar-day'
import { notifyVacationSearchParamChanged } from '@/hooks/use-vacation-search-param'
import { format, isSameMonth, isSameYear } from 'date-fns'
import Image from 'next/image'
import { useAuth, useModulAktiv } from '@/components/auth-provider'
import { useBookingImportBadge } from '@/components/booking-import-badge-provider'
import { dateFnsLocale, formatLand } from '@/lib/i18n/format'

function UrlaubePageContent() {
  const t = useTranslations('urlaube.liste')
  const tc = useTranslations('common')
  const { canAccessConfig, user } = useAuth()
  const buchungsimportAn = useModulAktiv('buchungsimport')
  const router = useRouter()
  const searchParams = useSearchParams()
  const filterCampingplatzId = searchParams.get('campingplatz')
  const bookingImportCount = useBookingImportBadge()
  const [bookingImportOpen, setBookingImportOpen] = useState(false)
  const [vacationsViewMode, setVacationsViewMode] = useState<'aktuell' | 'archiv'>(() =>
    filterCampingplatzId ? 'archiv' : 'aktuell'
  )
  const {
    data: vacations,
    setData: setVacations,
    refetch: refetchVacations,
  } = useVacationsQuery()
  const [isLoading, setIsLoading] = useState(false)
  const [showNewVacationDialog, setShowNewVacationDialog] = useState(false)
  const [editingVacationId, setEditingVacationId] = useState<string | null>(null)
  const [deleteVacationId, setDeleteVacationId] = useState<string | null>(null)
  const [openMenuId, setOpenMenuId] = useState<string | null>(null)
  const [vacationCampingplaetze, setVacationCampingplaetze] = useState<Record<string, Campingplatz[]>>(
    {}
  )
  const { data: allCampingplaetze, refetch: refetchCampingplaetze } = useCampingplaetzeQuery()
  const [routeInfo, setRouteInfo] = useState<Record<string, CampingplatzRouteInfo>>({})
  const routeInfoRef = useRef(routeInfo)
  routeInfoRef.current = routeInfo

  // Kein Visibility-API-Refetch: Aktuell/Archiv-Cutoff läuft über Kalendertag (kostenlos).
  const calendarDay = useAppCalendarDay()

  useEffect(() => {
    if (searchParams.get('bookingImport') === '1' && canAccessConfig && buchungsimportAn) {
      setBookingImportOpen(true)
    }
  }, [searchParams, canAccessConfig, buchungsimportAn])

  // Altes share_target zeigte auf /urlaube – ohne bookingImport zum Chooser umleiten.
  useEffect(() => {
    if (searchParams.get('bookingImport') === '1') return
    if (searchParams.get('id')) return
    if (searchParams.get('campingplatz')) return
    const hasShare =
      searchParams.has('title') || searchParams.has('text') || searchParams.has('url')
    if (!hasShare) return
    const params = new URLSearchParams()
    for (const key of ['title', 'text', 'url'] as const) {
      const v = searchParams.get(key)
      if (v) params.set(key, v)
    }
    router.replace(params.toString() ? `/share?${params.toString()}` : '/share')
  }, [searchParams, router])

  const handleBookingImportOpenChange = (open: boolean) => {
    setBookingImportOpen(open)
    if (
      !open &&
      (searchParams.get('bookingImport') ||
        searchParams.get('id') ||
        searchParams.get('text') ||
        searchParams.get('title') ||
        searchParams.get('url'))
    ) {
      const params = new URLSearchParams(searchParams.toString())
      params.delete('bookingImport')
      params.delete('id')
      params.delete('text')
      params.delete('title')
      params.delete('url')
      const qs = params.toString()
      router.replace(qs ? `/urlaube?${qs}` : '/urlaube')
    }
  }

  useEffect(() => {
    const controller = new AbortController()
    const loadAllAssignments = async () => {
      if (vacations.length === 0) {
        setVacationCampingplaetze({})
        return
      }
      try {
        const res = await fetch('/api/vacations/campingplaetze', {
          signal: controller.signal,
        })
        const payload = (await res.json()) as ApiResponse<Record<string, Campingplatz[]>>
        if (!payload.success || !payload.data) {
          const empty: Record<string, Campingplatz[]> = {}
          for (const v of vacations) empty[v.id] = []
          setVacationCampingplaetze(empty)
          return
        }
        const fromApi = payload.data
        const map: Record<string, Campingplatz[]> = {}
        for (const v of vacations) {
          map[v.id] = fromApi[v.id] ?? []
        }
        setVacationCampingplaetze(map)
      } catch (error) {
        if (error instanceof Error && error.name === 'AbortError') return
        console.error('Failed to fetch vacation camping assignments:', error)
        const empty: Record<string, Campingplatz[]> = {}
        for (const v of vacations) empty[v.id] = []
        setVacationCampingplaetze(empty)
      }
    }
    void loadAllAssignments()
    return () => controller.abort()
  }, [vacations])

  const uniqueVacationCampingplatzIds = useMemo(() => {
    const seen = new Set<string>()
    for (const cp of Object.values(vacationCampingplaetze).flat()) {
      if (cp.lat && cp.lng) seen.add(cp.id)
    }
    return [...seen].sort()
  }, [vacationCampingplaetze])

  const uniqueVacationCampingplatzIdsKey = uniqueVacationCampingplatzIds.join(',')

  // Offline-Cache zuerst (Entfernung/Fahrzeit für Übersicht)
  useEffect(() => {
    if (!user?.id || !uniqueVacationCampingplatzIdsKey) return
    let aborted = false
    const userId = user.id

    void (async () => {
      for (const cpId of uniqueVacationCampingplatzIds) {
        if (aborted) return
        if (isOverviewRouteComplete(routeInfoRef.current[cpId])) continue
        const cached = await getCachedRoute(userId, cpId)
        if (!cached || aborted) continue
        setRouteInfo((prev) => ({
          ...prev,
          [cpId]: mergeCampingplatzRouteInfo(prev[cpId], cacheEntryToRouteInfo(cached)),
        }))
      }
    })()

    return () => {
      aborted = true
    }
  }, [user?.id, uniqueVacationCampingplatzIdsKey, uniqueVacationCampingplatzIds])

  // Max. wenige neue Routen-API-Calls pro Seitenbesuch
  useEffect(() => {
    if (!user?.id || !uniqueVacationCampingplatzIdsKey) return
    let aborted = false
    const controller = new AbortController()
    const userId = user.id

    void (async () => {
      let apiCalls = 0
      for (const cpId of uniqueVacationCampingplatzIds) {
        if (aborted || apiCalls >= OVERVIEW_MAX_ROUTE_API_FETCHES) break
        if (isOverviewRouteComplete(routeInfoRef.current[cpId])) continue
        const fetchKey = routeFetchKey('camping', cpId)
        if (!shouldFetchRoute(fetchKey)) continue
        const cp = Object.values(vacationCampingplaetze)
          .flat()
          .find((c) => c.id === cpId)
        if (!cp?.lat || !cp.lng) continue

        recordRouteFetchAttempt(fetchKey)
        apiCalls++
        try {
          const res = await fetch('/api/routes/campingplatz', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ campingplatzId: cpId }),
            signal: controller.signal,
          })
          if (!res.ok || aborted) continue
          const data = (await res.json()) as {
            success?: boolean
            data?: CampingplatzRouteInfo & {
              provider?: 'google' | 'haversine'
              encodedPolyline?: string | null
              returnEncodedPolyline?: string | null
            }
          }
          const incoming = parseCampingplatzRouteApiData(data.data)
          if (!data.success || !incoming || aborted) continue
          setRouteInfo((prev) => ({
            ...prev,
            [cpId]: mergeCampingplatzRouteInfo(prev[cpId], incoming),
          }))
          try {
            await cacheRoute(userId, routeInfoToCacheEntry(userId, cpId, incoming))
          } catch (cacheErr) {
            console.warn('cacheRoute failed:', cacheErr)
          }
        } catch {
          if (aborted) return
        }
      }
    })()

    return () => {
      aborted = true
      controller.abort()
    }
  }, [user?.id, uniqueVacationCampingplatzIdsKey, uniqueVacationCampingplatzIds, vacationCampingplaetze])

  const campingAssignmentsReady =
    vacations.length === 0 ||
    vacations.every((v) => vacationCampingplaetze[v.id] !== undefined)

  // Sortierung: Hauptliste „Aktuell“ aufsteigend nach Start; Archiv und Campingplatz-Filtern immer absteigend.
  const displayedVacations = useMemo(() => {
    let list = [...vacations]

    if (filterCampingplatzId) {
      list = list.filter((v) =>
        (vacationCampingplaetze[v.id] ?? []).some((c) => c.id === filterCampingplatzId)
      )
    }

    const today = new Date(`${calendarDay}T12:00:00`)
    const cutoffDate = new Date(today)
    cutoffDate.setDate(cutoffDate.getDate() - 7)

    if (vacationsViewMode === 'aktuell') {
      list = list.filter((v) => {
        const endDate = new Date(v.enddatum)
        endDate.setHours(0, 0, 0, 0)
        return endDate >= cutoffDate
      })
    }

    const byStartAsc = (a: Vacation, b: Vacation) =>
      new Date(a.startdatum).getTime() - new Date(b.startdatum).getTime()
    const byStartDesc = (a: Vacation, b: Vacation) =>
      new Date(b.startdatum).getTime() - new Date(a.startdatum).getTime()

    if (filterCampingplatzId || vacationsViewMode === 'archiv') {
      list.sort(byStartDesc)
    } else {
      list.sort(byStartAsc)
    }

    return list
  }, [vacations, vacationCampingplaetze, filterCampingplatzId, vacationsViewMode, calendarDay])

  const filterCampingplatzName = useMemo(() => {
    if (!filterCampingplatzId) return null
    return allCampingplaetze.find((c) => c.id === filterCampingplatzId)?.name ?? null
  }, [filterCampingplatzId, allCampingplaetze])

  const handleEditVacation = (vacation: Vacation, fromDropdown = false) => {
    setEditingVacationId(vacation.id)
    if (fromDropdown) {
      requestAnimationFrame(() => {
        requestAnimationFrame(() => setShowNewVacationDialog(true))
      })
    } else {
      setShowNewVacationDialog(true)
    }
  }

  const handleDeleteVacation = (vacationId: string) => {
    setDeleteVacationId(vacationId)
  }

  const executeDeleteVacation = async () => {
    if (!deleteVacationId) return
    const vacationId = deleteVacationId

    setIsLoading(true)
    try {
      const res = await fetch(`/api/vacations?id=${vacationId}`, {
        method: 'DELETE'
      })
      const data = (await res.json()) as ApiResponse<boolean>
      if (data.success) {
        setVacations(vacations.filter(v => v.id !== vacationId))
      } else {
        alert('Fehler beim Löschen des Urlaubs: ' + (apiFehlertext(data) ?? 'Unbekannt'))
      }
    } catch (error) {
      console.error('Failed to delete vacation:', error)
      alert('Fehler beim Löschen des Urlaubs')
    } finally {
      setIsLoading(false)
    }
  }

  const handleSelectVacation = (vacationId: string) => {
    if (typeof window !== 'undefined') {
      sessionStorage.setItem('packlistVacationId', vacationId)
    }
    router.push(`/packliste?vacation=${vacationId}`)
    notifyVacationSearchParamChanged()
  }

  // Verhindert, dass der Card-Touch (nach Dropdown-Auswahl) als Klick zählt – nur auf Mobile relevant
  const ignoreNextCardClickRef = useRef(false)

  const handleCardClick = (vacationId: string) => {
    if (ignoreNextCardClickRef.current) {
      ignoreNextCardClickRef.current = false
      return
    }
    router.push(`/urlaube/${vacationId}`)
  }

  const formatVacationDateRange = (start: string, end: string) => {
    const startDate = new Date(start)
    const endDate = new Date(end)
    const sameYear = isSameYear(startDate, endDate)
    const sameMonth = isSameMonth(startDate, endDate)

    const dayStart = format(startDate, 'd.', { locale: dateFnsLocale() })
    const dayEnd = format(endDate, 'd.', { locale: dateFnsLocale() })

    if (sameYear && sameMonth) {
      const monthYear = format(endDate, 'LLLL yyyy', { locale: dateFnsLocale() })
      return `${dayStart} bis ${dayEnd} ${monthYear}`
    }

    if (sameYear && !sameMonth) {
      const partStart = format(startDate, 'd. LLLL', { locale: dateFnsLocale() })
      const partEnd = format(endDate, 'd. LLLL yyyy', { locale: dateFnsLocale() })
      return `${partStart} bis ${partEnd}`
    }

    const fullStart = format(startDate, 'd. LLLL yyyy', { locale: dateFnsLocale() })
    const fullEnd = format(endDate, 'd. LLLL yyyy', { locale: dateFnsLocale() })
    return `${fullStart} bis ${fullEnd}`
  }

  return (
    <PageShell
      containerClassName="space-y-6"
      afterContent={
        canAccessConfig ? (
          <BookingImportDialog
            open={bookingImportOpen}
            onOpenChange={handleBookingImportOpenChange}
            initialPendingId={searchParams.get('id')}
            initialBetreff={searchParams.get('title') ?? ''}
            initialInhalt={
              searchParams.get('text')?.trim() ||
              searchParams.get('url')?.trim() ||
              ''
            }
            pendingCount={bookingImportCount}
            onConfirmed={() => {
              void refetchVacations()
              void refetchCampingplaetze()
            }}
          />
        ) : null
      }
    >
      <PageHeader
        title="Meine Urlaube"
        subtitle={
          vacationsViewMode === 'aktuell'
            ? filterCampingplatzId
              ? 'Zukünftige und bis zu 7 Tage zurück (neuestes Datum zuerst)'
              : 'Zukünftige und bis zu 7 Tage zurückliegende Reisen'
            : filterCampingplatzId
              ? 'Alle Zuordnungen zu diesem Platz (neuestes Datum zuerst)'
              : 'Alle Urlaube (neuestes Datum zuerst)'
        }
        actions={
          <DropdownMenu modal={false}>
            <DropdownMenuTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-9 w-9 shrink-0 rounded-full border-0 bg-transparent text-foreground shadow-none hover:bg-neutral-100 focus-visible:ring-2 focus-visible:ring-primary/30"
                aria-label="Weitere Aktionen"
              >
                <MoreVertical className="h-5 w-5" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="z-20 min-w-[10rem]">
              {vacationsViewMode === 'archiv' ? (
                <DropdownMenuItem
                  className="cursor-pointer gap-2"
                  onSelect={() => setVacationsViewMode('aktuell')}
                >
                  <CalendarIcon className="h-4 w-4 shrink-0" />
                  {t('naechsteUrlaube')}
                </DropdownMenuItem>
              ) : (
                <DropdownMenuItem
                  className="cursor-pointer gap-2"
                  onSelect={() => setVacationsViewMode('archiv')}
                >
                  <Archive className="h-4 w-4 shrink-0" />
                  {t('urlaubsarchiv')}
                </DropdownMenuItem>
              )}
              {canAccessConfig && buchungsimportAn && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    className="cursor-pointer gap-2"
                    onSelect={() => setBookingImportOpen(true)}
                  >
                    <MailPlus className="h-4 w-4 shrink-0" />
                    {t('buchungImportieren')}
                    {bookingImportCount > 0 ? ` (${bookingImportCount})` : ''}
                  </DropdownMenuItem>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        }
      />

          <VacationEditModal
            open={showNewVacationDialog}
            onOpenChange={(open) => {
              setShowNewVacationDialog(open)
              if (!open) setEditingVacationId(null)
            }}
            vacationId={editingVacationId}
            onSaved={({ vacation, campingplaetze, isNew }) => {
              if (isNew) {
                setVacations((prev) => [...prev, vacation])
                router.push(`/urlaube/${vacation.id}`)
              } else {
                setVacations((prev) =>
                  prev.map((v) => (v.id === vacation.id ? vacation : v))
                )
              }
              setVacationCampingplaetze((prev) => ({
                ...prev,
                [vacation.id]: campingplaetze,
              }))
            }}
          />

          {/* Urlaub löschen – Bestätigung */}
          <ConfirmDialog
            open={!!deleteVacationId}
            onOpenChange={(open) => !open && setDeleteVacationId(null)}
            title="Urlaub löschen"
            description="Sind Sie sicher, dass Sie diesen Urlaub löschen möchten?"
            onConfirm={executeDeleteVacation}
            isLoading={isLoading}
          />

          {/* Vacations List */}
          <div className="grid gap-4 min-w-0">
            {filterCampingplatzId && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-muted/40 px-3 py-2 text-sm">
                <span className="min-w-0 text-muted-foreground">
                  {t.rich('filterHinweis', {
                    name: filterCampingplatzName ?? t('diesemCampingplatz'),
                    strong: (chunks) => <span className="font-medium text-foreground">{chunks}</span>,
                  })}
                </span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="shrink-0 bg-card"
                  onClick={() => router.replace('/urlaube')}
                >
                  {t('alleUrlaube')}
                </Button>
              </div>
            )}

            {filterCampingplatzId && !campingAssignmentsReady ? (
              <Card>
                <CardContent className="py-8 text-center text-sm text-muted-foreground">
                  {t('zuordnungenLaden')}
                </CardContent>
              </Card>
            ) : displayedVacations.length === 0 ? (
              <BrandEmptyState
                className="min-h-[40vh]"
                illustration={
                  filterCampingplatzId ? (
                    <SearchEmptyIllustration className={EMPTY_ILLUSTRATION_CLASS} />
                  ) : (
                    <VacationEmptyIllustration className={EMPTY_ILLUSTRATION_CLASS} />
                  )
                }
                title={
                  filterCampingplatzId
                    ? 'Keine Treffer'
                    : 'Noch keine Urlaube'
                }
                description={
                  filterCampingplatzId
                    ? 'Zu diesem Campingplatz gibt es in der aktuellen Ansicht keinen Urlaub.'
                    : canAccessConfig
                      ? 'Legt den ersten Trip an – danach könnt ihr Packlisten, Plätze und Mitreisende verknüpfen.'
                      : 'Sobald Urlaube angelegt sind, erscheinen sie hier.'
                }
              />
            ) : (
              displayedVacations.map((vacation) => {
                const places = vacationCampingplaetze[vacation.id] ?? []
                const coverUrl = firstCampingplatzCoverSrc(places, 640)
                return (
                <Card
                  key={vacation.id}
                  className="cursor-pointer hover:shadow-md transition-shadow min-w-0 overflow-hidden"
                  onClick={() => handleCardClick(vacation.id)}
                >
                  {coverUrl ? (
                    <div className="relative h-24 w-full overflow-hidden bg-muted sm:h-[7.5rem]">
                      <Image
                        src={coverUrl}
                        alt=""
                        width={640}
                        height={200}
                        unoptimized
                        className="h-full w-full object-cover object-center"
                      />
                    </div>
                  ) : null}
                  <CardHeader>
                    <div className="flex justify-between items-start">
                      <div className="flex-1">
                        <CardTitle>{vacation.titel}</CardTitle>
                        <div className="text-sm text-muted-foreground">
                          <div className="space-y-1 mt-2">
                            {vacation.abfahrtdatum && (
                              <p>
                                {t('reisebeginn', {
                                  date: format(new Date(vacation.abfahrtdatum), 'd. LLLL yyyy', {
                                    locale: dateFnsLocale(),
                                  }),
                                })}
                              </p>
                            )}
                            <p>
                              {t('zeitraum', {
                                range: formatVacationDateRange(vacation.startdatum, vacation.enddatum),
                              })}
                            </p>
                            {places.length === 0 && (
                              <p className="text-sm">
                                {t('keineCampingplaetzeKurz')}
                              </p>
                            )}
                          </div>
                        </div>
                      </div>
                      {canAccessConfig && (
                      <DropdownMenu modal={false} open={openMenuId === vacation.id} onOpenChange={(o) => setOpenMenuId(o ? vacation.id : null)}>
                        <DropdownMenuTrigger asChild>
                          <Button aria-label="Weitere Aktionen"
                            variant="ghost"
                            size="sm"
                            className="h-8 w-8 p-0"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <MoreVertical className="h-4 w-4" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" onClick={(e) => e.stopPropagation()}>
                          <DropdownMenuItem
                            onSelect={() => {
                              ignoreNextCardClickRef.current = true
                              setOpenMenuId(null)
                              handleEditVacation(vacation, true)
                            }}
                          >
                            <Pencil className="h-4 w-4 mr-2" />
                            {tc('edit')}
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            onSelect={() => {
                              ignoreNextCardClickRef.current = true
                              setOpenMenuId(null)
                              handleDeleteVacation(vacation.id)
                            }}
                            className="text-destructive focus:text-destructive"
                          >
                            <Trash2 className="h-4 w-4 mr-2" />
                            {tc('delete')}
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                      )}
                    </div>
                  </CardHeader>
                  <CardContent>
                    <Button 
                      variant="outline" 
                      size="sm"
                      onClick={(e) => {
                        e.stopPropagation()
                        handleSelectVacation(vacation.id)
                      }}
                    >
                      {t('packlisteOeffnen')}
                    </Button>
                    <div className="mt-3 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-medium">{t('campingplaetze')}</span>
                      </div>
                      <div className="space-y-1">
                        {places.length === 0 ? (
                          <p className="text-xs text-muted-foreground">
                            {t('keineCampingplaetze')}
                          </p>
                        ) : (
                          places.map((cp) => {
                            const r = routeInfo[cp.id]
                            return (
                              <ListTile
                                key={cp.id}
                                role="button"
                                tabIndex={0}
                                className={cn(
                                  'px-3 py-2 flex items-start justify-between gap-3 cursor-pointer transition-colors hover:bg-muted',
                                  cp.is_archived && 'opacity-60 bg-muted/60'
                                )}
                                onClick={(e) => {
                                  e.stopPropagation()
                                  router.push(`/campingplaetze/${cp.id}`)
                                }}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter' || e.key === ' ') {
                                    e.preventDefault()
                                    e.stopPropagation()
                                    router.push(`/campingplaetze/${cp.id}`)
                                  }
                                }}
                              >
                                <div className="flex gap-3 flex-1 min-w-0">
                                  <EntityThumb
                                    src={campingplatzListThumbnailSrc(cp)}
                                    size="sm"
                                  />
                                  <div className="space-y-1 min-w-0 flex-1">
                                    <div className="flex items-center gap-2">
                                      <span className="font-semibold text-sm truncate">
                                        {cp.name}
                                      </span>
                                    </div>
                                    <div className="text-xs text-gray-600">
                                      {`${cp.ort}, ${formatLand(cp.land)}`}
                                      {cp.bundesland && ` (${cp.bundesland})`}
                                    </div>
                                    {r && (
                                      <div className="flex items-center gap-1 text-xs text-gray-600 mt-0.5">
                                        <Route className="h-3.5 w-3.5 text-brand-heading" />
                                        <span>
                                          {Math.round(r.distanceKm)} km
                                          {r.durationMinutes != null && (() => {
                                            const hours = Math.floor(r.durationMinutes / 60)
                                            const minutes = Math.round(r.durationMinutes % 60)
                                            const parts: string[] = []
                                            if (hours > 0) parts.push(`${hours} h`)
                                            if (minutes > 0 || hours === 0)
                                              parts.push(`${minutes} min`)
                                            return ` · ${parts.join(' ')}`
                                          })()}
                                        </span>
                                      </div>
                                    )}
                                  </div>
                                </div>
                              </ListTile>
                            )
                          })
                        )}
                      </div>
                    </div>
                  </CardContent>
                </Card>
                )
              })
            )}
          </div>

      {/* FAB: Neuer Urlaub – nur Admin */}
      {canAccessConfig && (
        <BrandFab
          onClick={() => {
            setEditingVacationId(null)
            setShowNewVacationDialog(true)
          }}
          aria-label="Neuer Urlaub"
        />
      )}
    </PageShell>
  )
}

/** Remount wenn sich der Campingplatz-Filter ändert, damit clientseitiges Navigieren /urlaube ↔ ?campingplatz= nie veralteten View-Modus übernimmt. */
function UrlaubePageGate() {
  const searchParams = useSearchParams()
  const campingFilter = searchParams.get('campingplatz') ?? ''
  return <UrlaubePageContent key={campingFilter} />
}

function UrlaubeLoadingFallback() {
  const tc = useTranslations('common')
  return (
    <div className="flex min-h-[50vh] flex-col items-center justify-center gap-2 text-sm text-muted-foreground">
      {tc('loading')}
    </div>
  )
}

export default function UrlaubePage() {
  return (
    <Suspense fallback={<UrlaubeLoadingFallback />}>
      <UrlaubePageGate />
    </Suspense>
  )
}
