'use client'

import { Suspense, useEffect, useMemo, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { useQuery } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { MailPlus, MoreVertical } from 'lucide-react'
import { useAuth, useModulAktiv } from '@/components/auth-provider'
import { useBookingImportBadge } from '@/components/booking-import-badge-provider'
import {
  EMPTY_ILLUSTRATION_CLASS,
  SearchEmptyIllustration,
  VacationEmptyIllustration,
} from '@/components/brand-empty-illustrations'
import { BrandEmptyState } from '@/components/brand-empty-state'
import { BrandFab } from '@/components/brand-fab'
import { BrandIconWell } from '@/components/brand-icon-well'
import {
  LazyBookingImportDialog as BookingImportDialog,
  LazyVacationEditModal as VacationEditModal,
} from '@/components/lazy-dialogs'
import { ListSkeleton } from '@/components/list-skeleton'
import { PageHeader } from '@/components/page-header'
import { PageShell } from '@/components/page-shell'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { JahresStreifen } from '@/components/urlaube/jahres-streifen'
import { NaechsterUrlaubCard, type Packstand } from '@/components/urlaube/naechster-urlaub-card'
import { UrlaubTile } from '@/components/urlaube/urlaub-tile'
import { useAppCalendarDay } from '@/hooks/use-app-calendar-day'
import { useCampingplaetzeQuery, useVacationsQuery } from '@/hooks/use-stammdaten-queries'
import { notifyVacationSearchParamChanged } from '@/hooks/use-vacation-search-param'
import { fetchApiData } from '@/lib/api-query'
import type { UrlaubCampingplatz } from '@/lib/db/types'
import { queryKeys } from '@/lib/query-keys'
import { gliedereUrlaube, istLaufend } from '@/lib/urlaubsliste'

function UrlaubePageContent() {
  const t = useTranslations('urlaube.liste')
  const { canAccessConfig } = useAuth()
  const buchungsimportAn = useModulAktiv('buchungsimport')
  const router = useRouter()
  const searchParams = useSearchParams()
  const filterCampingplatzId = searchParams.get('campingplatz')
  const bookingImportCount = useBookingImportBadge()
  const [bookingImportOpen, setBookingImportOpen] = useState(false)
  const [showNewVacationDialog, setShowNewVacationDialog] = useState(false)
  // Kein Visibility-API-Refetch: laufend/geplant/vergangen hängt nur am Kalendertag (kostenlos).
  const today = useAppCalendarDay()

  const vacationsQuery = useVacationsQuery()
  const { data: vacations, setData: setVacations, refetch: refetchVacations } = vacationsQuery
  const { data: allCampingplaetze, refetch: refetchCampingplaetze } = useCampingplaetzeQuery()
  // Bei jedem Öffnen frisch: Plätze und Buchungen ändern sich auf der Detailseite
  const plaetzeQuery = useQuery({
    queryKey: queryKeys.vacations.plaetze,
    queryFn: () => fetchApiData<Record<string, UrlaubCampingplatz[]>>('/api/vacations/campingplaetze'),
    staleTime: 0,
  })
  const plaetze = plaetzeQuery.data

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

  const gliederung = useMemo(
    () =>
      gliedereUrlaube(
        filterCampingplatzId
          ? vacations.filter((v) => plaetze?.[v.id]?.some((p) => p.id === filterCampingplatzId))
          : vacations,
        today
      ),
    [vacations, plaetze, filterCampingplatzId, today]
  )
  const { naechster, danach, jahre, anzahl } = gliederung

  // Packstand nur für den nächsten Urlaub – unterwegs wird er nicht angezeigt
  const packstandId = naechster && !istLaufend(naechster, today) ? naechster.id : null
  const { data: packstand } = useQuery({
    queryKey: queryKeys.vacations.packstand(packstandId ?? ''),
    queryFn: () =>
      fetchApiData<Packstand>(`/api/vacations/packstand?vacationId=${encodeURIComponent(packstandId ?? '')}`),
    enabled: packstandId != null,
    staleTime: 0,
  })

  const ersterPlatzId = naechster ? plaetze?.[naechster.id]?.[0]?.id : undefined
  const anfahrtKm = allCampingplaetze.find((c) => c.id === ersterPlatzId)?.route_from_home?.distanceKm ?? null
  const filterCampingplatzName = allCampingplaetze.find((c) => c.id === filterCampingplatzId)?.name ?? null

  const openPackliste = (vacationId: string) => {
    sessionStorage.setItem('packlistVacationId', vacationId)
    router.push(`/packliste?vacation=${vacationId}`)
    notifyVacationSearchParamChanged()
  }

  // Der Filter braucht die Zuordnungen; ohne sie sähe die Liste fälschlich leer aus
  const laedt =
    (vacations.length === 0 && vacationsQuery.isPending) || (filterCampingplatzId != null && plaetzeQuery.isPending)
  const leer = !laedt && !naechster && jahre.length === 0

  const zaehler = [
    anzahl.laufend > 0 && t('laufend', { anzahl: anzahl.laufend }),
    anzahl.geplant > 0
      ? t('geplant', { anzahl: anzahl.geplant })
      : anzahl.laufend === 0 && !filterCampingplatzId && t('nichtsGeplant'),
    anzahl.vergangen > 0 && t('vergangen', { anzahl: anzahl.vergangen }),
  ].filter(Boolean)

  return (
    <PageShell
      breite="standard"
      // Unten Platz für den FAB
      containerClassName="space-y-6 pb-24 md:pb-24"
      afterContent={
        canAccessConfig ? (
          <>
            <BookingImportDialog
              open={bookingImportOpen}
              onOpenChange={handleBookingImportOpenChange}
              initialPendingId={searchParams.get('id')}
              initialBetreff={searchParams.get('title') ?? ''}
              initialInhalt={searchParams.get('text')?.trim() || searchParams.get('url')?.trim() || ''}
              pendingCount={bookingImportCount}
              onConfirmed={() => {
                void refetchVacations()
                void refetchCampingplaetze()
                void plaetzeQuery.refetch()
              }}
            />
            <VacationEditModal
              open={showNewVacationDialog}
              onOpenChange={setShowNewVacationDialog}
              vacationId={null}
              onSaved={({ vacation }) => {
                setVacations((prev) => [...prev, vacation])
                router.push(`/urlaube/${vacation.id}`)
              }}
            />
            <BrandFab onClick={() => setShowNewVacationDialog(true)} aria-label={t('neuerUrlaub')} />
          </>
        ) : null
      }
    >
      <PageHeader
        title={t('titel')}
        subtitle={laedt || leer ? undefined : zaehler.join(' · ')}
        actions={
          canAccessConfig && buchungsimportAn ? (
            <DropdownMenu modal={false}>
              <DropdownMenuTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-9 w-9 shrink-0 rounded-full border-0 bg-transparent text-foreground shadow-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-primary/30"
                  aria-label={t('weitereAktionen')}
                >
                  <MoreVertical className="h-5 w-5" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="z-20 min-w-[10rem]">
                <DropdownMenuItem className="cursor-pointer gap-2" onSelect={() => setBookingImportOpen(true)}>
                  <MailPlus className="h-4 w-4 shrink-0" />
                  {t('buchungImportieren')}
                  {bookingImportCount > 0 ? ` (${bookingImportCount})` : ''}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          ) : null
        }
      />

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

      {laedt ? <ListSkeleton rows={4} thumb label={t('laden')} /> : null}

      {leer ? (
        <BrandEmptyState
          className="min-h-[40vh]"
          illustration={
            filterCampingplatzId ? (
              <SearchEmptyIllustration className={EMPTY_ILLUSTRATION_CLASS} />
            ) : (
              <VacationEmptyIllustration className={EMPTY_ILLUSTRATION_CLASS} />
            )
          }
          title={filterCampingplatzId ? t('keineTreffer') : t('nochKeine')}
          description={
            filterCampingplatzId
              ? t('keineTrefferText')
              : canAccessConfig
                ? t('nochKeineText')
                : t('nochKeineTextLesend')
          }
        />
      ) : null}

      {!laedt && naechster ? (
        <NaechsterUrlaubCard
          vacation={naechster}
          today={today}
          plaetze={plaetze?.[naechster.id]}
          anfahrtKm={anfahrtKm}
          packstand={packstand}
          onOpenPackliste={() => openPackliste(naechster.id)}
        />
      ) : null}

      {!laedt && !naechster && jahre.length > 0 && !filterCampingplatzId ? (
        <section className="flex flex-col items-center gap-3 rounded-xl border border-subtle bg-card px-5 py-7 text-center shadow-sm">
          <BrandIconWell icon="event" className="h-14 w-14 rounded-xl" iconClassName="text-3xl" />
          <h2 className="text-xl font-bold text-brand-heading">{t('keinUrlaubGeplant')}</h2>
          {canAccessConfig ? (
            <p className="max-w-xs text-sm text-muted-foreground">{t('keinUrlaubGeplantText')}</p>
          ) : null}
        </section>
      ) : null}

      {!laedt && danach.length > 0 ? (
        <section aria-labelledby="urlaube-danach" className="space-y-3">
          <h2 id="urlaube-danach" className="text-base font-bold text-brand-heading">
            {t('danach')}
          </h2>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3 xl:gap-4">
            {danach.map((v) => (
              <UrlaubTile key={v.id} vacation={v} today={today} plaetze={plaetze?.[v.id]} />
            ))}
          </div>
        </section>
      ) : null}

      {!laedt && jahre.length > 0 ? (
        <section aria-labelledby="urlaube-vergangen" className="space-y-3">
          <div className="flex items-baseline justify-between gap-3">
            <h2 id="urlaube-vergangen" className="text-base font-bold text-brand-heading">
              {t('vergangeneUrlaube')}
            </h2>
            <span className="text-[13px] text-muted-foreground">
              {t('reisenNaechte', {
                reisen: anzahl.vergangen,
                naechte: jahre.reduce((summe, j) => summe + j.naechte, 0),
              })}
            </span>
          </div>
          <JahresStreifen jahre={jahre} plaetze={plaetze} alleOffen={filterCampingplatzId != null} />
        </section>
      ) : null}
    </PageShell>
  )
}

/** Remount wenn sich der Campingplatz-Filter ändert, damit clientseitiges Navigieren /urlaube ↔ ?campingplatz= nie den alten Aufklapp-Zustand übernimmt. */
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
