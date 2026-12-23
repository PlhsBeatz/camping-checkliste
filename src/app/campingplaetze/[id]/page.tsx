'use client'

import { apiFehlertext } from '@/lib/api-fehlertext'
import { useAuth } from '@/components/auth-provider'
import { useParams, useRouter, useSearchParams } from 'next/navigation'
import { Suspense, useCallback, useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { PageShell } from '@/components/page-shell'
import { PageHeader } from '@/components/page-header'
import { BackLink } from '@/components/back-link'
import { peekCampingplaetzeListHref } from '@/lib/campingplaetze-list-navigation'
import {
  MoreVertical,
  Pencil,
  RefreshCw,
  Trash2,
} from 'lucide-react'
import { toast } from 'sonner'
import { cn } from '@/lib/utils'
import type { ApiResponse } from '@/lib/api-types'
import { Campingplatz, type CampingplatzFoto } from '@/lib/db/types'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { CampingplatzEditModal } from '@/components/campingplatz-edit-modal'
import { CampingplatzFotos } from '@/components/campingplatz-detail/campingplatz-fotos'
import { LageUndAnfahrt, UrlaubeAmPlatz } from '@/components/campingplatz-detail/lage-und-anfahrt'
import { VorUndNachteile } from '@/components/campingplatz-detail/vor-und-nachteile'
import {
  CAMPINGPLATZ_RANDSPALTE,
  CAMPINGPLATZ_RASTER,
  CampingplatzDetailSkeleton,
} from '@/components/campingplatz-detail/campingplatz-detail-skeleton'
import { buildAdacRouteUrl, formatAdacPlace } from '@/lib/adac-maps'
import {
  getCachedCampingplatz,
  getCachedCampingplatzFotos,
  getCachedRoute,
  getCachedHomeLocation,
} from '@/lib/offline-sync'
import {
  cacheCampingplatz,
  cacheCampingplatzFotos,
  cacheRoute,
  cacheHomeLocation,
} from '@/lib/offline-db'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { formatLand } from '@/lib/i18n/format'
import { queryKeys } from '@/lib/query-keys'
import {
  cacheEntryToRouteInfo,
  parseCampingplatzRouteApiData,
  routeInfoToCacheEntry,
  type CampingplatzRouteInfo,
} from '@/lib/client-route-info'
import { buildPlatzplanUrl } from '@/lib/platzplan-url'
import { CampingplatzPlatzplanSection } from '@/components/campingplatz-platzplan-section'


type CampingplatzDetail = {
  campingplatz: Campingplatz | null
  fotos: CampingplatzFoto[]
  error: string | null
}

const EMPTY_FOTOS: CampingplatzFoto[] = []

/** Detail laden; offline aus IndexedDB. Fehler kommen als `error` zurück (kein Retry nötig). */
async function loadCampingplatzDetail(id: string): Promise<CampingplatzDetail> {
  const fromCache = async (): Promise<CampingplatzDetail | null> => {
    if (typeof navigator === 'undefined' || navigator.onLine) return null
    const [cp, ft] = await Promise.all([getCachedCampingplatz(id), getCachedCampingplatzFotos(id)])
    return cp ? { campingplatz: cp, fotos: ft, error: null } : null
  }
  try {
    const res = await fetch(`/api/campingplaetze/${id}`)
    const data = (await res.json()) as ApiResponse<{
      campingplatz: Campingplatz
      fotos: CampingplatzFoto[]
    }>
    if (!data.success || !data.data) {
      return (await fromCache()) ?? { campingplatz: null, fotos: [], error: apiFehlertext(data) ?? 'Nicht gefunden' }
    }
    try {
      await cacheCampingplatz(data.data.campingplatz)
      await cacheCampingplatzFotos(id, data.data.fotos)
    } catch (e) {
      console.warn('Cache write failed:', e)
    }
    return { campingplatz: data.data.campingplatz, fotos: data.data.fotos, error: null }
  } catch {
    return (await fromCache()) ?? { campingplatz: null, fotos: [], error: 'Laden fehlgeschlagen' }
  }
}

function CampingplatzDetailEditModalGate({
  detailId,
  campingplatz,
  onSaved,
  onRefreshCampingplatz,
}: {
  detailId: string
  campingplatz: Campingplatz | null
  onSaved: (saved: Campingplatz) => void
  onRefreshCampingplatz?: (id: string) => Promise<void>
}) {
  const searchParams = useSearchParams()
  const router = useRouter()
  const open = searchParams.has('bearbeiten') && campingplatz != null
  const pendingSuggestionId = searchParams.get('vorschlag')
  return (
    <CampingplatzEditModal
      open={open}
      onOpenChange={(next) => {
        if (!next) router.replace(`/campingplaetze/${detailId}`, { scroll: false })
      }}
      initialCampingplatz={campingplatz}
      onSaved={onSaved}
      onRefreshCampingplatz={onRefreshCampingplatz}
      pendingSuggestionId={pendingSuggestionId}
    />
  )
}

export default function CampingplatzDetailPage() {
  const t = useTranslations('campingplaetze.detail')
  const tc = useTranslations('common')
  const params = useParams()
  const id = typeof params.id === 'string' ? params.id : ''
  const router = useRouter()
  const { user, loading, canAccessConfig } = useAuth()
  const queryClient = useQueryClient()
  const detailQuery = useQuery({
    queryKey: queryKeys.campingplaetze.detail(id ?? ''),
    enabled: !!id,
    queryFn: () => loadCampingplatzDetail(id!),
  })
  const campingplatz = detailQuery.data?.campingplatz ?? null
  const fotos = detailQuery.data?.fotos ?? EMPTY_FOTOS
  const loadError = detailQuery.data?.error ?? null
  const setCampingplatz = (saved: Campingplatz) =>
    queryClient.setQueryData<CampingplatzDetail>(queryKeys.campingplaetze.detail(saved.id), (prev) => ({
      campingplatz: saved,
      fotos: prev?.fotos ?? [],
      error: null,
    }))
  const [routeInfo, setRouteInfo] = useState<{
    distanceKm: number
    durationMinutes: number
  } | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<Campingplatz | null>(null)
  const [archivePrompt, setArchivePrompt] = useState<Campingplatz | null>(null)
  const [deleteBusy, setDeleteBusy] = useState(false)
  const [homeCoords, setHomeCoords] = useState<{ lat: number; lng: number } | null>(null)
  const [homeCoordsLoaded, setHomeCoordsLoaded] = useState(false)
  const [checkBusy, setCheckBusy] = useState(false)
  const [listHref, setListHref] = useState('/campingplaetze')

  useEffect(() => {
    setListHref(peekCampingplaetzeListHref())
  }, [])

  const refetchDetail = detailQuery.refetch
  const load = useCallback(async () => {
    if (!id) return
    await refetchDetail()
  }, [id, refetchDetail])

  useEffect(() => {
    if (!loading && !user) router.replace('/login')
  }, [loading, user, router])


  const runDataCheck = async () => {
    if (!id || checkBusy) return
    setCheckBusy(true)
    try {
      const res = await fetch(`/api/campingplaetze/${id}/check-updates`, { method: 'POST' })
      const data = (await res.json()) as ApiResponse<{
        changes: unknown[]
        suggestionId: string | null
      }>
      if (!data.success) {
        toast.error(apiFehlertext(data) ?? 'Prüfung fehlgeschlagen')
        return
      }
      const changes = data.data?.changes ?? []
      const suggestionId = data.data?.suggestionId
      if (changes.length === 0) {
        toast.success('Keine Änderungen gefunden.')
        await load()
        return
      }
      toast.success(
        `${changes.length} mögliche Änderung${changes.length === 1 ? '' : 'en'} – bitte prüfen.`
      )
      const q = suggestionId
        ? `bearbeiten=1&vorschlag=${encodeURIComponent(suggestionId)}`
        : 'bearbeiten=1'
      router.replace(`/campingplaetze/${encodeURIComponent(id)}?${q}`, { scroll: false })
    } catch {
      toast.error('Prüfung fehlgeschlagen')
    } finally {
      setCheckBusy(false)
    }
  }

  useEffect(() => {
    if (!campingplatz?.id || campingplatz.lat == null || campingplatz.lng == null) {
      setRouteInfo(null)
      return
    }
    if (!user?.id) return
    const userId = user.id
    const cpId = campingplatz.id
    let cancelled = false
    void (async () => {
      const applyRouteInfo = (info: CampingplatzRouteInfo) => {
        if (cancelled) return
        setRouteInfo({
          distanceKm: info.distanceKm,
          durationMinutes: info.durationMinutes,
        })
      }

      const cached = await getCachedRoute(userId, cpId)
      if (cached && !cancelled) {
        applyRouteInfo(cacheEntryToRouteInfo(cached))
      }

      try {
        const res = await fetch('/api/routes/campingplatz', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ campingplatzId: cpId }),
        })
        const data = (await res.json()) as {
          success?: boolean
          data?: CampingplatzRouteInfo & {
            provider?: 'google' | 'haversine'
            encodedPolyline?: string | null
            returnEncodedPolyline?: string | null
          }
        }
        const incoming = parseCampingplatzRouteApiData(data.data)
        if (!cancelled && data.success && incoming) {
          applyRouteInfo(incoming)
          try {
            await cacheRoute(userId, routeInfoToCacheEntry(userId, cpId, incoming))
          } catch (cacheErr) {
            console.warn('cacheRoute failed:', cacheErr)
          }
        }
      } catch {
        if (cancelled) return
        if (!cached) {
          setRouteInfo(null)
        }
      }
    })()
    return () => {
      cancelled = true
    }
  }, [campingplatz?.id, campingplatz?.lat, campingplatz?.lng, user?.id])

  const openInAdacMaps = async (cp: Campingplatz) => {
    if (cp.lat == null || cp.lng == null) {
      const labelFallback = `${cp.name}, ${cp.ort}, ${formatLand(cp.land)}`
      const urlFallback = `https://maps.adac.de/routenplaner?poi=${encodeURIComponent(labelFallback)}`
      window.open(urlFallback, '_blank')
      return
    }

    let coords = homeCoords
    if (!homeCoordsLoaded) {
      try {
        const res = await fetch('/api/profile/home-location')
        const data = (await res.json()) as ApiResponse<{
          heimat_adresse: string | null
          heimat_lat: number | null
          heimat_lng: number | null
        }>
        if (data.success && data.data) {
          // In IndexedDB spiegeln (auch wenn Lat/Lng fehlen, damit Adresse offline da ist)
          try {
            await cacheHomeLocation({
              heimat_adresse: data.data.heimat_adresse ?? null,
              heimat_lat: data.data.heimat_lat ?? null,
              heimat_lng: data.data.heimat_lng ?? null,
            })
          } catch (cacheErr) {
            console.warn('cacheHomeLocation failed:', cacheErr)
          }
          if (data.data.heimat_lat != null && data.data.heimat_lng != null) {
            coords = { lat: data.data.heimat_lat, lng: data.data.heimat_lng }
            setHomeCoords(coords)
          } else {
            coords = null
          }
        } else {
          coords = null
        }
      } catch {
        // Offline-Fallback
        const cached = await getCachedHomeLocation()
        if (cached?.heimat_lat != null && cached.heimat_lng != null) {
          coords = { lat: cached.heimat_lat, lng: cached.heimat_lng }
          setHomeCoords(coords)
        } else {
          coords = null
        }
      } finally {
        setHomeCoordsLoaded(true)
      }
    }

    if (!coords) {
      window.open(
        buildAdacRouteUrl(formatAdacPlace(cp.lat, cp.lng, 6)),
        '_blank'
      )
      return
    }

    const start = formatAdacPlace(coords.lat, coords.lng, 1)
    const target = formatAdacPlace(cp.lat, cp.lng, 6)
    window.open(buildAdacRouteUrl(`${start},${target}`), '_blank')
  }

  const executeDelete = async () => {
    if (!deleteTarget) return
    const target = deleteTarget
    setDeleteBusy(true)
    try {
      const res = await fetch(`/api/campingplaetze?id=${target.id}`, { method: 'DELETE' })
      if (res.status === 409) {
        const data = (await res.json()) as { requireArchive?: boolean; error?: string }
        if (data.requireArchive) {
          setArchivePrompt(target)
        } else {
          alert(apiFehlertext(data) ?? 'Campingplatz kann nicht gelöscht werden.')
        }
      } else {
        const data = (await res.json()) as { success?: boolean; error?: string; archived?: boolean }
        if (!data.success) {
          alert('Fehler beim Löschen: ' + (apiFehlertext(data) ?? 'Unbekannt'))
        } else {
          router.push('/campingplaetze')
        }
      }
    } catch {
      alert('Fehler beim Löschen des Campingplatzes.')
    } finally {
      setDeleteBusy(false)
      setDeleteTarget(null)
    }
  }

  const executeArchive = async () => {
    if (!archivePrompt) return
    setDeleteBusy(true)
    try {
      const res = await fetch(
        `/api/campingplaetze?id=${archivePrompt.id}&forceArchive=true`,
        { method: 'DELETE' }
      )
      const data = (await res.json()) as { success?: boolean; error?: string }
      if (!data.success) {
        alert('Fehler beim Archivieren: ' + (apiFehlertext(data) ?? 'Unbekannt'))
      } else {
        router.push('/campingplaetze')
      }
    } catch {
      alert('Fehler beim Archivieren.')
    } finally {
      setDeleteBusy(false)
      setArchivePrompt(null)
    }
  }

  const subtitle =
    campingplatz != null
      ? [
          [campingplatz.ort, formatLand(campingplatz.land)].filter(Boolean).join(', ') +
            (campingplatz.bundesland ? ` (${campingplatz.bundesland})` : ''),
          t(`platzTypen.${campingplatz.platz_typ}`),
          campingplatz.is_archived ? t('archived') : null,
        ]
          .filter(Boolean)
          .join(' · ')
      : '—'

  if (!id) {
    return null
  }

  const platzplanUrl = campingplatz ? buildPlatzplanUrl(campingplatz, null) : null

  const dialoge = (
    <>
      <Suspense fallback={null}>
        <CampingplatzDetailEditModalGate
          detailId={id}
          campingplatz={campingplatz}
          onSaved={(saved) => setCampingplatz(saved)}
          onRefreshCampingplatz={async (cid) => {
            if (cid === id) await load()
          }}
        />
      </Suspense>

      <ConfirmDialog
        open={!!deleteTarget}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null)
        }}
        title="Campingplatz löschen"
        description="Möchten Sie diesen Campingplatz wirklich löschen? Falls er Urlaubsreisen zugeordnet ist, werden Sie ggf. zum Archivieren aufgefordert."
        onConfirm={executeDelete}
        isLoading={deleteBusy}
      />

      <ConfirmDialog
        open={!!archivePrompt}
        onOpenChange={(open) => {
          if (!open) setArchivePrompt(null)
        }}
        title="Campingplatz archivieren"
        description="Dieser Campingplatz ist bereits Urlaubsreisen zugeordnet. Statt ihn zu löschen, kann er archiviert werden. Möchten Sie ihn archivieren?"
        onConfirm={executeArchive}
        isLoading={deleteBusy}
      />
    </>
  )

  return (
    <PageShell rahmen containerClassName="space-y-6" afterContent={dialoge}>
      <PageHeader
        title={campingplatz?.name ?? t('title')}
        subtitle={subtitle}
        leading={<BackLink href={listHref} variant="icon" label={t('backToList')} className="-mx-1.5" />}
        actions={
          canAccessConfig && campingplatz ? (
            <DropdownMenu>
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
              <DropdownMenuContent align="end" className="min-w-[10rem]">
                <DropdownMenuItem
                  className="cursor-pointer gap-2"
                  onClick={() =>
                    router.replace(
                      `/campingplaetze/${encodeURIComponent(id)}?bearbeiten=1`,
                      { scroll: false }
                    )
                  }
                >
                  <Pencil className="h-4 w-4" />
                  {tc('edit')}
                </DropdownMenuItem>
                <DropdownMenuItem
                  className="cursor-pointer gap-2"
                  disabled={checkBusy}
                  onClick={() => void runDataCheck()}
                >
                  <RefreshCw className={cn('h-4 w-4', checkBusy && 'animate-spin')} />
                  {checkBusy ? t('dataChecking') : t('dataCheck')}
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  className="cursor-pointer gap-2 text-destructive focus:text-destructive"
                  onClick={() => setDeleteTarget(campingplatz)}
                >
                  <Trash2 className="h-4 w-4" />
                  {tc('delete')}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          ) : null
        }
      />

      {loadError && (
        <div className="rounded-lg border border-destructive/50 bg-destructive/10 p-4 text-sm">{loadError}</div>
      )}

      {!campingplatz && !loadError && <CampingplatzDetailSkeleton label={t('loading')} />}

      {campingplatz && (
        <div className={CAMPINGPLATZ_RASTER}>
          <CampingplatzFotos fotos={fotos} videoLink={campingplatz.video_link} />
          <div className={CAMPINGPLATZ_RANDSPALTE}>
            <LageUndAnfahrt
              campingplatz={campingplatz}
              route={routeInfo}
              onNavigation={() => void openInAdacMaps(campingplatz)}
            />
            {(campingplatz.urlaube_zuordnungen ?? 0) > 0 && (
              <UrlaubeAmPlatz campingplatzId={campingplatz.id} anzahl={campingplatz.urlaube_zuordnungen ?? 0} />
            )}
          </div>
          <div className="min-w-0 space-y-6">
            <VorUndNachteile vorteile={campingplatz.pros} nachteile={campingplatz.cons} />
            <Suspense fallback={null}>
              <CampingplatzPlatzplanSection
                campingplatzId={campingplatz.id}
                platzplanUrl={platzplanUrl}
                platzplanHinweis={campingplatz.platzplan_hinweis}
                canManage={canAccessConfig}
                onRefresh={load}
              />
            </Suspense>
          </div>
        </div>
      )}
    </PageShell>
  )
}
