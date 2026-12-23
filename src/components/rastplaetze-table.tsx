'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import type { Rastplatz } from '@/lib/db/types'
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
  Pencil,
  Trash2,
  ThumbsUp,
  ThumbsDown,
  ExternalLink,
  MoreVertical,
  MapPin,
  Search,
  Filter,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { CountryFlag } from '@/components/country-flag'
import { compareText, formatLand } from '@/lib/i18n/format'
import { merkmalLabel } from '@/lib/rastplatz-merkmale'
import { RASTPLATZ_KATEGORIEN, rastplatzKategorieLabel } from '@/lib/rastplatz-place-types'
import { openRastplatzInAdac, openRastplatzInGoogleMaps } from '@/lib/maps-export'
import {
  DEFAULT_RASTPLATZ_FILTER,
  filterRastplaetze,
  type RastplatzBewertungFilter,
} from '@/lib/rastplatz-filter'

interface RastplaetzeTableProps {
  items: Rastplatz[]
  onEdit: (item: Rastplatz) => void
  onDelete: (item: Rastplatz) => void
}

export function RastplaetzeTable({ items, onEdit, onDelete }: RastplaetzeTableProps) {
  const t = useTranslations('rastplaetze.table')
  const tc = useTranslations('common')
  const router = useRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const filterArchivDefault = DEFAULT_RASTPLATZ_FILTER.filterArchiv

  const searchFromUrl = searchParams.get('q') ?? ''
  const filterLand = searchParams.get('land') ?? 'all'
  const filterBundesland = searchParams.get('bundesland') ?? 'all'
  const filterBewertung = (searchParams.get('bewertung') ??
    DEFAULT_RASTPLATZ_FILTER.filterBewertung) as RastplatzBewertungFilter
  const filterKategorie = searchParams.get('kategorie') ?? 'all'
  const filterArchiv = searchParams.get('archiv') ?? filterArchivDefault

  const [search, setSearch] = useState(searchFromUrl)
  const [showFilters, setShowFilters] = useState(() => {
    if (typeof window === 'undefined') return false
    const p = new URLSearchParams(window.location.search)
    return !!(
      p.get('bundesland') ||
      p.get('kategorie') ||
      (p.get('archiv') && p.get('archiv') !== filterArchivDefault) ||
      (p.get('bewertung') && p.get('bewertung') !== DEFAULT_RASTPLATZ_FILTER.filterBewertung)
    )
  })
  const [openMenuId, setOpenMenuId] = useState<string | null>(null)
  const [landFilterScrollbarVisible, setLandFilterScrollbarVisible] = useState(false)
  const landScrollHideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const setListParams = (patch: Record<string, string | null>) => {
    const params = new URLSearchParams(searchParams.toString())
    for (const [key, value] of Object.entries(patch)) {
      // Bewertung-Default ist „empfehlung“ (nicht „all“) – „all“ muss in der URL bleiben
      const isDefault =
        value == null ||
        value === '' ||
        (value === 'all' && key !== 'bewertung') ||
        (key === 'archiv' && value === filterArchivDefault) ||
        (key === 'bewertung' && value === DEFAULT_RASTPLATZ_FILTER.filterBewertung)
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search, searchFromUrl])

  const setFilterLand = (land: string) =>
    setListParams({
      land: land === 'all' ? null : land,
      bundesland: null,
    })
  const setFilterBundesland = (value: string) =>
    setListParams({ bundesland: value === 'all' ? null : value })
  const setFilterBewertung = (value: string) =>
    setListParams({
      bewertung: value === DEFAULT_RASTPLATZ_FILTER.filterBewertung ? null : value,
    })
  const setFilterKategorie = (value: string) =>
    setListParams({ kategorie: value === 'all' ? null : value })
  const setFilterArchiv = (value: string) =>
    setListParams({ archiv: value === filterArchivDefault ? null : value })

  const lands = useMemo(
    () =>
      Array.from(new Set(items.map((r) => r.land).filter((x): x is string => !!x))).sort((a, b) =>
        compareText(formatLand(a), formatLand(b))
      ),
    [items]
  )

  const bundeslaender = useMemo(() => {
    const source = filterLand === 'all' ? items : items.filter((r) => r.land === filterLand)
    return Array.from(
      new Set(source.map((r) => r.bundesland).filter((x): x is string => !!x))
    ).sort((a, b) => a.localeCompare(b))
  }, [items, filterLand])

  useEffect(() => {
    if (filterBundesland === 'all') return
    if (bundeslaender.includes(filterBundesland)) return
    setListParams({ bundesland: null })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filterBundesland, bundeslaender])

  useEffect(() => {
    return () => {
      if (landScrollHideTimerRef.current) clearTimeout(landScrollHideTimerRef.current)
    }
  }, [])

  const filtered = useMemo(
    () =>
      filterRastplaetze(items, {
        search,
        filterLand,
        filterBundesland,
        filterBewertung,
        filterKategorie,
        filterArchiv,
      }),
    [items, search, filterLand, filterBundesland, filterBewertung, filterKategorie, filterArchiv]
  )

  const groupedByRegion = useMemo(() => {
    const map: Record<
      string,
      {
        land: string
        bundesland: string
        items: Rastplatz[]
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
        items: g.items
          .slice()
          .sort(
            (a, b) =>
              (a.ort || '').localeCompare(b.ort || '') || a.name.localeCompare(b.name)
          ),
      }))
      .sort(
        (a, b) =>
          compareText(formatLand(a.land), formatLand(b.land)) ||
          a.bundesland.localeCompare(b.bundesland) ||
          (a.items[0]?.ort || '').localeCompare(b.items[0]?.ort || '')
      )
  }, [filtered])

  const hasNonDefaultFilters =
    !!search ||
    filterLand !== 'all' ||
    filterBundesland !== 'all' ||
    filterBewertung !== DEFAULT_RASTPLATZ_FILTER.filterBewertung ||
    filterKategorie !== 'all' ||
    filterArchiv !== filterArchivDefault

  const resetFilters = () => {
    setSearch('')
    setListParams({
      q: null,
      land: null,
      bundesland: null,
      bewertung: null,
      kategorie: null,
      archiv: null,
    })
  }

  const onLandFilterScroll = () => {
    setLandFilterScrollbarVisible(true)
    if (landScrollHideTimerRef.current) clearTimeout(landScrollHideTimerRef.current)
    landScrollHideTimerRef.current = setTimeout(() => {
      setLandFilterScrollbarVisible(false)
      landScrollHideTimerRef.current = null
    }, 900)
  }

  const renderCard = (r: Rastplatz) => (
    <ListTile
      key={r.id}
      className={cn('flex gap-3 items-start', r.is_archived && 'opacity-60 bg-muted/60')}
    >
      <div className="mt-0.5 shrink-0">
        {r.bewertung === 'empfehlung' ? (
          <ThumbsUp className="h-5 w-5 text-green-700" />
        ) : (
          <ThumbsDown className="h-5 w-5 text-red-700" />
        )}
      </div>
      {/* Am PC stehen Merkmale und Bemerkungen in einer eigenen Spalte */}
      <div className="flex-1 min-w-0 lg:grid lg:grid-cols-2 lg:items-center lg:gap-x-6">
        <div className="min-w-0">
          <div className="font-medium truncate">{r.name}</div>
          <div className="text-sm text-muted-foreground">
            {[rastplatzKategorieLabel(r.kategorie), r.ort, formatLand(r.land)].filter(Boolean).join(' · ')}
          </div>
        </div>
        <div className="min-w-0">
          {r.merkmale.length > 0 && (
            <div className="flex flex-wrap gap-1 mt-1">
              {r.merkmale.map((m) => (
                <span
                  key={m}
                  className="text-xs bg-muted border border-subtle rounded px-1.5 py-0.5"
                >
                  {merkmalLabel(m)}
                </span>
              ))}
            </div>
          )}
          {r.bemerkungen && (
            <p className="text-sm mt-1 text-foreground/80 line-clamp-2">{r.bemerkungen}</p>
          )}
        </div>
      </div>
      <div className="flex flex-col items-end gap-2 shrink-0" onClick={(e) => e.stopPropagation()}>
        {r.is_archived && (
          <span className="inline-flex items-center rounded-full bg-muted text-muted-foreground px-2 py-0.5 text-xs">
            {t('archiviert')}
          </span>
        )}
        <DropdownMenu
          open={openMenuId === r.id}
          onOpenChange={(o) => setOpenMenuId(o ? r.id : null)}
        >
          <DropdownMenuTrigger asChild>
            <Button aria-label="Weitere Aktionen" variant="ghost" size="sm" className="h-8 w-8 p-0">
              <MoreVertical className="h-4 w-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem
              onSelect={() => {
                setOpenMenuId(null)
                openRastplatzInGoogleMaps(r)
              }}
            >
              <ExternalLink className="h-4 w-4 mr-2" />
              {t('googleMapsOeffnen')}
            </DropdownMenuItem>
            <DropdownMenuItem
              onSelect={() => {
                setOpenMenuId(null)
                void openRastplatzInAdac(r)
              }}
            >
              <MapPin className="h-4 w-4 mr-2" />
              {t('adacOeffnen')}
            </DropdownMenuItem>
            <DropdownMenuItem
              onSelect={() => {
                setOpenMenuId(null)
                onEdit(r)
              }}
            >
              <Pencil className="h-4 w-4 mr-2" />
              {tc('edit')}
            </DropdownMenuItem>
            <DropdownMenuItem
              onSelect={() => {
                setOpenMenuId(null)
                onDelete(r)
              }}
              className="text-destructive"
            >
              <Trash2 className="h-4 w-4 mr-2" />
              {tc('delete')}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </ListTile>
  )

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
            aria-label="Filter ein- oder ausblenden"
          >
            <Filter className="h-4 w-4" />
          </Button>
        </div>

        {showFilters && (
          <div className="space-y-3 pt-2">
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
                <Label>{t('bewertung')}</Label>
                <Select value={filterBewertung} onValueChange={setFilterBewertung}>
                  <SelectTrigger>
                    <SelectValue placeholder="Bewertung" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">{t('alle')}</SelectItem>
                    <SelectItem value="empfehlung">{t('empfehlung')}</SelectItem>
                    <SelectItem value="no_go">{t('noGo')}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label>{t('typ')}</Label>
                <Select value={filterKategorie} onValueChange={setFilterKategorie}>
                  <SelectTrigger>
                    <SelectValue placeholder="Typ" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">{t('alleTypen')}</SelectItem>
                    {RASTPLATZ_KATEGORIEN.map((k) => (
                      <SelectItem key={k.value} value={k.value}>
                        {k.label}
                      </SelectItem>
                    ))}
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
            title={
              items.length === 0
                ? 'Noch keine Rastplätze'
                : filterBewertung === 'empfehlung' && !search && filterKategorie === 'all'
                  ? 'Keine Empfehlungen'
                  : filterBewertung === 'no_go' && !search && filterKategorie === 'all'
                    ? 'Keine No-Gos'
                    : 'Keine Treffer'
            }
            description={
              items.length === 0
                ? 'Sammelt empfehlenswerte Stopps und No-Gos für die nächste Tour.'
                : 'Mit den aktuellen Filtern oder der Suche passt kein Rastplatz. Filter zurücksetzen hilft oft.'
            }
          />
        ) : (
          <div className="space-y-4">
            {groupedByRegion.map((group) => (
              <div key={`${group.land}-${group.bundesland}`} className="space-y-2">
                <div className="text-xs font-semibold tracking-wide text-brand-heading px-1 mt-2">
                  {group.bundesland || 'Ohne Bundesland'}
                  <span className="text-muted-foreground"> · {formatLand(group.land) || 'Ohne Land'}</span>
                </div>
                <div className="space-y-2">{group.items.map((item) => renderCard(item))}</div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
