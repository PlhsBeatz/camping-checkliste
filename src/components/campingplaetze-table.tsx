'use client'

import React, { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { Campingplatz } from '@/lib/db/types'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { BrandEmptyState } from '@/components/brand-empty-state'
import { ListTile } from '@/components/list-tile'
import {
  EMPTY_ILLUSTRATION_CLASS,
  PlaceEmptyIllustration,
  SearchEmptyIllustration,
} from '@/components/brand-empty-illustrations'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import {
  Search,
  Filter,
  MoreVertical,
  Pencil,
  Trash2,
  Route,
  Globe2,
  PlayCircle,
  Star,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { campingplatzListThumbnailSrc } from '@/lib/campingplatz-photo-url'
import { CountryFlag } from '@/components/country-flag'
import { compareText, formatLand } from '@/lib/i18n/format'
import { EntityThumb } from '@/components/entity-thumb'
import {
  clearCampingplaetzeListScroll,
  peekCampingplaetzeListScroll,
  rememberCampingplaetzeListNavigation,
} from '@/lib/campingplaetze-list-navigation'

interface CampingplaetzeTableProps {
  items: Campingplatz[]
  onEdit: (item: Campingplatz) => void
  onDelete: (item: Campingplatz) => void
  /** Zeile antippen → Detail (ohne Menü / externe Links) */
  onRowClick?: (item: Campingplatz) => void
  showArchived?: boolean
}

const PREFS_KEY = 'campingplaetze-table-prefs-v1'
type SortMode = 'region' | 'distance' | 'name'
type FilterWunsch = 'all' | 'wish' | 'nowish'
type FilterBesucht = 'all' | 'visited' | 'never'
type FilterCoords = 'all' | 'with'

interface TablePrefs {
  sortMode: SortMode
  filterWunsch: FilterWunsch
  filterBesucht: FilterBesucht
  filterCoords: FilterCoords
  maxFahrzeitMin: number | null
}

function loadPrefs(): Partial<TablePrefs> | null {
  if (typeof window === 'undefined') return null
  try {
    const raw = localStorage.getItem(PREFS_KEY)
    if (!raw) return null
    return JSON.parse(raw) as Partial<TablePrefs>
  } catch {
    return null
  }
}

const ROUTE_FETCH_CONCURRENCY = 4

function isAufWunschliste(item: Campingplatz): boolean {
  return (item as { aufwunschliste?: boolean }).aufwunschliste !== false
}

function isTopFavorit(item: Campingplatz): boolean {
  return !!(item as { top_favorit?: boolean }).top_favorit
}

function cmpTopThen(
  a: Campingplatz,
  b: Campingplatz,
  then: (a: Campingplatz, b: Campingplatz) => number
): number {
  const da = isTopFavorit(a) ? 1 : 0
  const db = isTopFavorit(b) ? 1 : 0
  if (db !== da) return db - da
  return then(a, b)
}

export function CampingplaetzeTable({
  items,
  onEdit,
  onDelete,
  onRowClick,
  showArchived = false,
}: CampingplaetzeTableProps) {
  const t = useTranslations('campingplaetze.table')
  const tm = useTranslations('campingplaetze.merkliste')
  const tc = useTranslations('common')
  const router = useRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const prefs0 = loadPrefs()
  const filterArchivDefault = showArchived ? 'all' : 'active'

  // Listen-Filter in der URL → Browser-Zurück behält Land/Bundesland/Suche
  const searchFromUrl = searchParams.get('q') ?? ''
  const filterLand = searchParams.get('land') ?? 'all'
  const filterBundesland = searchParams.get('bundesland') ?? 'all'
  const filterTyp = searchParams.get('typ') ?? 'all'
  const filterArchiv = searchParams.get('archiv') ?? filterArchivDefault

  // Suche lokal tippen, URL leicht verzögert syncen (weniger Router-Rauschen)
  const [search, setSearch] = useState(searchFromUrl)
  const [sortMode, setSortMode] = useState<SortMode>(prefs0?.sortMode ?? 'region')
  const [filterWunsch, setFilterWunsch] = useState<FilterWunsch>(prefs0?.filterWunsch ?? 'wish')
  const [filterBesucht, setFilterBesucht] = useState<FilterBesucht>(prefs0?.filterBesucht ?? 'all')
  const [filterCoords, setFilterCoords] = useState<FilterCoords>(prefs0?.filterCoords ?? 'all')
  const [maxFahrzeitMin, setMaxFahrzeitMin] = useState<number | null>(
    prefs0?.maxFahrzeitMin !== undefined ? prefs0.maxFahrzeitMin : null
  )
  const [showFilters, setShowFilters] = useState(() => {
    if (typeof window === 'undefined') return false
    const p = new URLSearchParams(window.location.search)
    return !!(
      p.get('bundesland') ||
      p.get('typ') ||
      (p.get('archiv') && p.get('archiv') !== filterArchivDefault)
    )
  })
  const [openMenuId, setOpenMenuId] = useState<string | null>(null)
  const [landFilterScrollbarVisible, setLandFilterScrollbarVisible] = useState(false)
  const landScrollHideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [extraDistances, setExtraDistances] = useState<
    Record<string, { distanceKm: number; durationMinutes: number }>
  >({})

  const setListParams = (patch: Record<string, string | null>) => {
    const params = new URLSearchParams(searchParams.toString())
    params.delete('bearbeiten')
    for (const [key, value] of Object.entries(patch)) {
      const isDefault =
        value == null ||
        value === '' ||
        value === 'all' ||
        (key === 'archiv' && value === filterArchivDefault)
      if (isDefault) params.delete(key)
      else params.set(key, value)
    }
    const qs = params.toString()
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false })
  }

  useEffect(() => {
    setSearch(searchFromUrl)
  }, [searchFromUrl])

  useEffect(() => {
    if (search === searchFromUrl) return
    const id = window.setTimeout(() => {
      setListParams({ q: search ? search : null })
    }, 250)
    return () => window.clearTimeout(id)
    // setListParams über searchParams; bewusst nur search/searchFromUrl
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search, searchFromUrl])

  const setFilterLand = (land: string) =>
    setListParams({
      land: land === 'all' ? null : land,
      // Landwechsel: Bundesland zurücksetzen (passt oft nicht mehr)
      bundesland: null,
    })
  const setFilterBundesland = (value: string) =>
    setListParams({ bundesland: value === 'all' ? null : value })
  const setFilterTyp = (value: string) => setListParams({ typ: value === 'all' ? null : value })
  const setFilterArchiv = (value: string) =>
    setListParams({ archiv: value === filterArchivDefault ? null : value })

  useEffect(() => {
    const toSave: TablePrefs = {
      sortMode,
      filterWunsch,
      filterBesucht,
      filterCoords,
      maxFahrzeitMin,
    }
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify(toSave))
    } catch {
      /* ignore */
    }
  }, [sortMode, filterWunsch, filterBesucht, filterCoords, maxFahrzeitMin])

  const mergedDistances = useMemo(() => {
    const out: Record<string, { distanceKm: number; durationMinutes: number }> = {
      ...extraDistances,
    }
    for (const item of items) {
      const r = item.route_from_home
      if (r) {
        out[item.id] = {
          distanceKm: r.distanceKm,
          durationMinutes: r.durationMinutes,
        }
      }
    }
    return out
  }, [items, extraDistances])

  const lands = useMemo(
    () =>
      Array.from(
        new Set(
          items
            .map((c) => c.land)
            .filter((x) => !!x)
        )
      ).sort((a, b) => compareText(formatLand(a), formatLand(b))),
    [items]
  )

  const bundeslaender = useMemo(() => {
    const source =
      filterLand === 'all' ? items : items.filter((c) => c.land === filterLand)
    return Array.from(
      new Set(source.map((c) => c.bundesland).filter((x): x is string => !!x))
    ).sort((a, b) => a.localeCompare(b))
  }, [items, filterLand])

  // Ungültiges Bundesland (z. B. nach Landwechsel per URL) bereinigen
  useEffect(() => {
    if (filterBundesland === 'all') return
    if (bundeslaender.includes(filterBundesland)) return
    setListParams({ bundesland: null })
    // setListParams/searchParams absichtlich nicht als Deps: nur bei mismatch triggern
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filterBundesland, bundeslaender])

  const filtered = useMemo(() => {
    return items.filter((item) => {
      if (filterArchiv === 'active' && item.is_archived) return false
      if (filterArchiv === 'archived' && !item.is_archived) return false
      if (filterLand !== 'all' && item.land !== filterLand) return false
      if (filterBundesland !== 'all' && (item.bundesland || '') !== filterBundesland) return false
      if (filterTyp !== 'all' && item.platz_typ !== filterTyp) return false
      if (filterWunsch === 'wish' && !isAufWunschliste(item)) return false
      if (filterWunsch === 'nowish' && isAufWunschliste(item)) return false
      if (filterBesucht === 'visited' && (item.urlaube_zuordnungen ?? 0) === 0) return false
      if (filterBesucht === 'never' && (item.urlaube_zuordnungen ?? 0) > 0) return false
      if (filterCoords === 'with' && (item.lat == null || item.lng == null)) return false
      if (maxFahrzeitMin != null && maxFahrzeitMin > 0) {
        const min = mergedDistances[item.id]?.durationMinutes
        if (min == null) return false
        if (min > maxFahrzeitMin) return false
      }
      if (search) {
        const q = search.toLowerCase()
        const text =
          `${item.name} ${item.ort} ${item.land} ${formatLand(item.land)} ${item.bundesland ?? ''} ${item.webseite ?? ''}`
        if (!text.toLowerCase().includes(q)) return false
      }
      return true
    })
  }, [
    items,
    filterArchiv,
    filterLand,
    filterBundesland,
    filterTyp,
    filterWunsch,
    filterBesucht,
    filterCoords,
    maxFahrzeitMin,
    mergedDistances,
    search,
  ])

  useEffect(() => {
    let cancelled = false
    const ac = new AbortController()
    const inFlight = new Set<string>()

    const missing = filtered.filter((i) => {
      if (i.lat == null || i.lng == null) return false
      if (mergedDistances[i.id]) return false
      return true
    })

    const fetchOne = async (item: Campingplatz) => {
      if (cancelled || inFlight.has(item.id)) return
      inFlight.add(item.id)
      try {
        const res = await fetch('/api/routes/campingplatz', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ campingplatzId: item.id }),
          signal: ac.signal,
        })
        if (!res.ok || cancelled) return
        const data = (await res.json()) as {
          success?: boolean
          data?: { distanceKm: number; durationMinutes: number }
        }
        if (data.success && data.data && !cancelled) {
          setExtraDistances((prev) => {
            if (prev[item.id]) return prev
            return {
              ...prev,
              [item.id]: {
                distanceKm: data.data!.distanceKm,
                durationMinutes: data.data!.durationMinutes,
              },
            }
          })
        }
      } catch {
        /* Abbruch / offline */
      } finally {
        inFlight.delete(item.id)
      }
    }

    const run = async () => {
      for (let i = 0; i < missing.length && !cancelled; i += ROUTE_FETCH_CONCURRENCY) {
        const chunk = missing.slice(i, i + ROUTE_FETCH_CONCURRENCY)
        await Promise.all(chunk.map((c) => fetchOne(c)))
      }
    }
    void run()
    return () => {
      cancelled = true
      ac.abort()
    }
  }, [filtered, mergedDistances])

  useEffect(() => {
    return () => {
      if (landScrollHideTimerRef.current) clearTimeout(landScrollHideTimerRef.current)
    }
  }, [])

  // Nach Zurück von der Detailseite: Scrollposition wiederherstellen
  useEffect(() => {
    const y = peekCampingplaetzeListScroll()
    if (y == null) return
    const id = window.setTimeout(() => {
      window.scrollTo({ top: y, behavior: 'auto' })
      clearCampingplaetzeListScroll()
    }, 100)
    return () => window.clearTimeout(id)
  }, [])

  const onLandFilterScroll = () => {
    setLandFilterScrollbarVisible(true)
    if (landScrollHideTimerRef.current) clearTimeout(landScrollHideTimerRef.current)
    landScrollHideTimerRef.current = setTimeout(() => {
      setLandFilterScrollbarVisible(false)
      landScrollHideTimerRef.current = null
    }, 900)
  }

  const groupedByRegion = useMemo(() => {
    const map: Record<
      string,
      {
        land: string
        bundesland: string
        items: Campingplatz[]
      }
    > = {}
    for (const item of filtered) {
      const land = item.land || ''
      const bundesland = item.bundesland ?? ''
      const key = `${land}|||${bundesland}`
      if (!map[key]) {
        map[key] = { land, bundesland, items: [] }
      }
      map[key].items.push(item)
    }
    return Object.values(map)
      .map((g) => ({
        ...g,
        items: g.items.slice().sort((a, b) =>
          cmpTopThen(a, b, (x, y) => x.ort.localeCompare(y.ort) || x.name.localeCompare(y.name))
        ),
      }))
      .sort((a, b) => {
        return (
          compareText(formatLand(a.land), formatLand(b.land)) ||
          a.bundesland.localeCompare(b.bundesland) ||
          (a.items[0]?.ort || '').localeCompare(b.items[0]?.ort || '')
        )
      })
  }, [filtered])

  const flatSorted = useMemo(() => {
    const list = filtered.slice()
    if (sortMode === 'name') {
      list.sort((a, b) => a.name.localeCompare(b.name))
      return list
    }
    if (sortMode === 'distance') {
      list.sort((a, b) => {
        const dx = mergedDistances[a.id]?.distanceKm
        const dy = mergedDistances[b.id]?.distanceKm
        if (dx == null && dy == null) return a.name.localeCompare(b.name)
        if (dx == null) return 1
        if (dy == null) return -1
        if (dx !== dy) return dx - dy
        return a.name.localeCompare(b.name)
      })
      return list
    }
    return []
  }, [filtered, sortMode, mergedDistances])

  const hasNonDefaultFilters =
    search ||
    filterLand !== 'all' ||
    filterBundesland !== 'all' ||
    filterTyp !== 'all' ||
    filterArchiv !== filterArchivDefault ||
    filterWunsch !== 'wish' ||
    filterBesucht !== 'all' ||
    filterCoords !== 'all' ||
    maxFahrzeitMin != null ||
    sortMode !== 'region'

  const resetFilters = () => {
    setSearch('')
    setListParams({
      q: null,
      land: null,
      bundesland: null,
      typ: null,
      archiv: null,
    })
    setFilterWunsch('wish')
    setFilterBesucht('all')
    setFilterCoords('all')
    setMaxFahrzeitMin(null)
    setSortMode('region')
  }

  const openDetail = (item: Campingplatz) => {
    rememberCampingplaetzeListNavigation()
    onRowClick?.(item)
  }

  const renderCard = (item: Campingplatz) => {
    const route = mergedDistances[item.id]
    const aufWunsch = isAufWunschliste(item)
    const top = isTopFavorit(item)
    // Am PC in eigener Spalte, sonst hinter dem Namen
    const links = (className: string) =>
      item.webseite || item.video_link ? (
        <div className={cn('flex items-center gap-1 text-muted-foreground', className)}>
          {item.webseite && (
            <button
              type="button"
              className="p-1 rounded hover:bg-muted hover:text-blue-600 transition-colors"
              onClick={(e) => {
                e.stopPropagation()
                window.open(item.webseite!, '_blank')
              }}
              aria-label="Webseite öffnen"
              title="Webseite öffnen"
            >
              <Globe2 className="h-3.5 w-3.5" />
            </button>
          )}
          {item.video_link && (
            <button
              type="button"
              className="p-1 rounded hover:bg-muted hover:text-blue-600 transition-colors"
              onClick={(e) => {
                e.stopPropagation()
                window.open(item.video_link!, '_blank')
              }}
              aria-label="Video öffnen"
              title="Video öffnen"
            >
              <PlayCircle className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      ) : null
    return (
      <ListTile
        key={item.id}
        className={cn(
          'flex items-start justify-between gap-3 lg:items-center',
          item.is_archived && 'opacity-60 bg-muted/60'
        )}
      >
        <div
          className={cn(
            'flex gap-3 flex-1 min-w-0 rounded-lg outline-none',
            onRowClick && 'cursor-pointer hover:bg-muted/30 -m-2 p-2 transition-colors'
          )}
          role={onRowClick ? 'button' : undefined}
          tabIndex={onRowClick ? 0 : undefined}
          onClick={() => openDetail(item)}
          onKeyDown={(e) => {
            if (!onRowClick) return
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault()
              openDetail(item)
            }
          }}
        >
          <EntityThumb src={campingplatzListThumbnailSrc(item)} size="sm" />
          <div className="min-w-0 flex-1 space-y-1 lg:grid lg:grid-cols-[minmax(0,1fr)_11rem_3.5rem] lg:items-center lg:gap-x-6 lg:gap-y-1 lg:space-y-0">
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              {top && (
                <span
                  className="inline-flex h-5 shrink-0 items-center justify-center rounded-full bg-amber-100 px-1.5 text-amber-800"
                  title={tm('liebling.name')}
                  aria-label={tm('liebling.name')}
                >
                  <Star className="h-3 w-3 fill-current" />
                </span>
              )}
              <span className="min-w-0 truncate font-semibold text-sm">{item.name}</span>
              {!aufWunsch && !item.is_archived && (
                <span className="inline-flex rounded-full bg-muted text-muted-foreground px-2 py-0.5 text-[10px] font-medium">
                  {tm('ausgeblendet')}
                </span>
              )}
              {(item.urlaube_zuordnungen ?? 0) > 0 && (
                <span
                  className="inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-orange-500 px-1.5 text-[10px] font-semibold leading-none text-white tabular-nums"
                  aria-label={`${item.urlaube_zuordnungen} Urlaube zugeordnet`}
                >
                  {item.urlaube_zuordnungen}
                </span>
              )}
              {links('lg:hidden')}
            </div>
            <div className="text-xs text-muted-foreground lg:col-start-1">
              {`${item.ort}, ${formatLand(item.land)}`}
              {item.bundesland && ` (${item.bundesland})`}
            </div>
            {route && (
              <div className="flex items-center gap-1 text-xs text-muted-foreground mt-0.5 lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:mt-0 lg:text-[13px]">
                <Route className="h-3.5 w-3.5 text-brand-heading" />
                <span>
                  {Math.round(route.distanceKm)} km
                  {route.durationMinutes != null &&
                    (() => {
                      const hours = Math.floor(route.durationMinutes / 60)
                      const minutes = Math.round(route.durationMinutes % 60)
                      const parts: string[] = []
                      if (hours > 0) parts.push(`${hours} h`)
                      if (minutes > 0 || hours === 0) parts.push(`${minutes} min`)
                      return ` · ${parts.join(' ')}`
                    })()}
                </span>
              </div>
            )}
            {links('hidden lg:col-start-3 lg:row-span-2 lg:row-start-1 lg:flex')}
          </div>
        </div>
        <div className="flex flex-col items-end gap-2 shrink-0" onClick={(e) => e.stopPropagation()}>
          {item.is_archived && (
            <span className="inline-flex items-center rounded-full bg-muted text-muted-foreground px-2 py-0.5 text-xs">
              {t('archiviert')}
            </span>
          )}
          <DropdownMenu
            open={openMenuId === item.id}
            onOpenChange={(o) => setOpenMenuId(o ? item.id : null)}
          >
            <DropdownMenuTrigger asChild>
              <Button aria-label="Weitere Aktionen" variant="ghost" size="sm" className="h-8 w-8 p-0">
                <MoreVertical className="h-4 w-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {item.webseite && (
                <DropdownMenuItem
                  onSelect={() => {
                    setOpenMenuId(null)
                    window.open(item.webseite!, '_blank')
                  }}
                >
                  <Globe2 className="h-4 w-4 mr-2" />
                  {t('webseiteOeffnen')}
                </DropdownMenuItem>
              )}
              {item.video_link && (
                <DropdownMenuItem
                  onSelect={() => {
                    setOpenMenuId(null)
                    window.open(item.video_link!, '_blank')
                  }}
                >
                  <PlayCircle className="h-4 w-4 mr-2" />
                  {t('videoOeffnen')}
                </DropdownMenuItem>
              )}
              <DropdownMenuItem
                onSelect={() => {
                  setOpenMenuId(null)
                  onEdit(item)
                }}
              >
                <Pencil className="h-4 w-4 mr-2" />
                {tc('edit')}
              </DropdownMenuItem>
              <DropdownMenuItem
                onSelect={() => {
                  setOpenMenuId(null)
                  onDelete(item)
                }}
                className="text-destructive"
              >
                <Trash2 className="h-4 w-4 mr-2" />
                {t('loeschenArchivieren')}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </ListTile>
    )
  }

  return (
    <div className="space-y-4">
      <div className="space-y-4 rounded-lg border border-subtle bg-card p-4 shadow-sm">
        {lands.length > 0 && (
          <div
            className={cn(
              'mb-1 flex gap-2 overflow-x-auto pb-1',
              !landFilterScrollbarVisible &&
                '[-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden'
            )}
            onScroll={onLandFilterScroll}
          >
            <button
              type="button"
              onClick={() => setFilterLand('all')}
              className={cn(
                'inline-flex items-center gap-1.5 px-3 py-1 rounded-full border text-xs whitespace-nowrap',
                filterLand === 'all'
                  ? 'bg-primary text-white border-primary'
                  : 'bg-card text-foreground hover:bg-muted'
              )}
            >
              <span className="text-[1em] leading-none select-none" aria-hidden>
                {'🌍'}
              </span>
              {t('alleLaender')}
            </button>
            {lands.map((land) => (
                <button
                  key={land}
                  type="button"
                  onClick={() => setFilterLand(land)}
                  className={cn(
                    'inline-flex items-center gap-1.5 px-3 py-1 rounded-full border text-xs whitespace-nowrap',
                    filterLand === land
                      ? 'bg-primary text-white border-primary'
                      : 'bg-card text-foreground hover:bg-muted'
                  )}
                >
                  <CountryFlag land={land} width={20} />
                  {formatLand(land)}
                </button>
              ))}
          </div>
        )}
        <div className="flex flex-row gap-2 items-center">
          <div className="flex-1 relative min-w-0">
            <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder="Suche nach Name, Ort oder Land..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-10"
            />
          </div>
          <Button
            variant={showFilters ? 'default' : 'outline'}
            size="icon"
            className="shrink-0"
            onClick={() => setShowFilters((s) => !s)}
            aria-label="Filter, Sortierung und Kriterien ein- oder ausblenden"
          >
            <Filter className="h-4 w-4" />
          </Button>
        </div>

        {showFilters && (
          <div className="space-y-4 pt-2">
            <div className="rounded-lg border border-primary/30 bg-primary/10 px-3 py-3 dark:border-green-900/50 dark:bg-green-950/40">
              <Label
                htmlFor="cp-sort-mode"
                className="text-xs font-semibold text-brand-heading"
              >
                {t('sortierung')}
              </Label>
              <Select value={sortMode} onValueChange={(v) => setSortMode(v as SortMode)}>
                <SelectTrigger
                  id="cp-sort-mode"
                  className="mt-1.5 w-full sm:max-w-md border-primary/20 bg-card/95 dark:border-white/10 dark:bg-card/90"
                >
                  <SelectValue placeholder="Sortierung wählen" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="region">{t('sortRegion')}</SelectItem>
                  <SelectItem value="distance">{t('sortDistance')}</SelectItem>
                  <SelectItem value="name">{t('sortName')}</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-3 pt-4">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                {t('filterkriterien')}
              </p>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            <div>
              <Label>{t('bundesland')}</Label>
              <Select value={filterBundesland} onValueChange={setFilterBundesland}>
                <SelectTrigger>
                  <SelectValue placeholder="Alle" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{t('alle')}</SelectItem>
                  {bundeslaender.map((b) => (
                    <SelectItem key={b} value={b}>
                      {b}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label>{t('platzTyp')}</Label>
              <Select value={filterTyp} onValueChange={setFilterTyp}>
                <SelectTrigger>
                  <SelectValue placeholder="Alle" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{t('alle')}</SelectItem>
                  <SelectItem value="Durchreise">{t('platzTypen.Durchreise')}</SelectItem>
                  <SelectItem value="Urlaubsplatz">{t('platzTypen.Urlaubsplatz')}</SelectItem>
                  <SelectItem value="Stellplatz">{t('platzTypen.Stellplatz')}</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label>{t('archiv')}</Label>
              <Select value={filterArchiv} onValueChange={setFilterArchiv}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="active">{t('nurAktive')}</SelectItem>
                  <SelectItem value="archived">{t('nurArchivierte')}</SelectItem>
                  <SelectItem value="all">{t('alle')}</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label htmlFor="cp-filter-merkliste">{tm('titel')}</Label>
              <Select
                value={filterWunsch}
                onValueChange={(v) => setFilterWunsch(v as FilterWunsch)}
              >
                <SelectTrigger id="cp-filter-merkliste">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="wish">{tm('titel')}</SelectItem>
                  <SelectItem value="nowish">{tm('filterAusgeblendete')}</SelectItem>
                  <SelectItem value="all">{t('alle')}</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label>{t('besuche')}</Label>
              <Select
                value={filterBesucht}
                onValueChange={(v) => setFilterBesucht(v as FilterBesucht)}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{t('alle')}</SelectItem>
                  <SelectItem value="visited">{t('schonBesucht')}</SelectItem>
                  <SelectItem value="never">{t('nieBesucht')}</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label>{t('koordinaten')}</Label>
              <Select
                value={filterCoords}
                onValueChange={(v) => setFilterCoords(v as FilterCoords)}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{t('alle')}</SelectItem>
                  <SelectItem value="with">{t('nurMitKoordinaten')}</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label>{t('maxFahrzeit')}</Label>
              <Select
                value={maxFahrzeitMin == null ? 'all' : String(maxFahrzeitMin)}
                onValueChange={(v) => {
                  if (v === 'all') setMaxFahrzeitMin(null)
                  else setMaxFahrzeitMin(Number(v))
                }}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{t('keinLimit')}</SelectItem>
                  <SelectItem value="60">{t('bisCa', { dauer: '1 h' })}</SelectItem>
                  <SelectItem value="90">{t('bisCa', { dauer: '1:30 h' })}</SelectItem>
                  <SelectItem value="120">{t('bisCa', { dauer: '2 h' })}</SelectItem>
                  <SelectItem value="150">{t('bisCa', { dauer: '2:30 h' })}</SelectItem>
                  <SelectItem value="180">{t('bisCa', { dauer: '3 h' })}</SelectItem>
                </SelectContent>
              </Select>
            </div>
              </div>
            </div>
          </div>
        )}

        <div className="text-sm text-muted-foreground flex items-center justify-between">
          <div>
            {t('anzahl', { shown: filtered.length, total: items.length })}
            {hasNonDefaultFilters && (
              <Button variant="link" size="sm" className="ml-2 h-auto p-0" onClick={resetFilters}>
                {t('filterZuruecksetzen')}
              </Button>
            )}
          </div>
        </div>
      </div>

      <div>
        {filtered.length === 0 ? (
          <BrandEmptyState
            className="min-h-[40vh]"
            illustration={
              items.length === 0 ? (
                <PlaceEmptyIllustration className={EMPTY_ILLUSTRATION_CLASS} />
              ) : (
                <SearchEmptyIllustration className={EMPTY_ILLUSTRATION_CLASS} />
              )
            }
            title={items.length === 0 ? 'Noch keine Campingplätze' : 'Keine Treffer'}
            description={
              items.length === 0
                ? 'Legt eure Lieblingsplätze an – mit Region, Typ und Notizen für die nächste Reise.'
                : 'Mit den aktuellen Filtern oder der Suche passt kein Campingplatz. Filter zurücksetzen hilft oft.'
            }
          />
        ) : sortMode === 'region' ? (
          <div className="space-y-4">
            {groupedByRegion.map((group) => (
              <div key={`${group.land}-${group.bundesland}`} className="space-y-2">
                <div className="text-xs font-semibold tracking-wide text-brand-heading px-1 mt-2">
                  {group.bundesland || t('ohneBundesland')}
                  <span className="text-muted-foreground"> · {formatLand(group.land)}</span>
                </div>
                <div className="space-y-2">{group.items.map((item) => renderCard(item))}</div>
              </div>
            ))}
          </div>
        ) : (
          <div className="space-y-2">{flatSorted.map((item) => renderCard(item))}</div>
        )}
      </div>
    </div>
  )
}
