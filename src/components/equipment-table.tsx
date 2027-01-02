'use client'

import React, { useState, useMemo, useCallback, useRef, useEffect } from 'react'
import { createPortal } from 'react-dom'
import { useVirtualizer } from '@tanstack/react-virtual'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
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
import { CircleCheck, Search, Filter, Star, MoreVertical, Pencil, Trash2, ExternalLink, Sigma, Wrench, RefreshCw } from 'lucide-react'
import { BulkSelectButton } from '@/components/bulk-select-button'
import type { BulkSelection } from '@/hooks/use-bulk-selection'
import { BrandEmptyState } from '@/components/brand-empty-state'
import {
  EMPTY_ILLUSTRATION_CLASS,
  GearEmptyIllustration,
  SearchEmptyIllustration,
} from '@/components/brand-empty-illustrations'
import {
  anschaffungsjahr,
  lifecycleYearsFromItems,
  matchesLifecycleFilter,
  type LifecycleFilterField,
  type LifecycleFilterYear,
} from '@/lib/equipment-lifecycle'
import { todayInAppTimezone } from '@/lib/app-timezone'
import { EquipmentItem, Category, MainCategory, TransportVehicle, Tag } from '@/lib/db/types'
import type { FaelligkeitAmpelStatus } from '@/lib/faelligkeit-status'
import { FaelligkeitAmpelBadge } from '@/components/wartung/faelligkeit-ampel-badge'
import { useTranslations } from 'next-intl'
import { useEquipmentStatusLabel, useRegelKurzLabel } from '@/hooks/use-equipment-labels'
import { formatNumber } from '@/lib/i18n/format'
import { RAHMEN_BREITE } from '@/components/page-shell'
import { cn } from '@/lib/utils'
import { useIsMobile } from '@/hooks/use-mobile'
import { Checkbox } from '@/components/ui/checkbox'
import { CategorySelectGroupedItems } from '@/components/category-select-grouped'

interface EquipmentTableProps {
  equipmentItems: EquipmentItem[]
  categories: Category[]
  mainCategories: MainCategory[]
  transportVehicles: TransportVehicle[]
  tags: Tag[]
  onEdit: (item: EquipmentItem) => void
  onDelete: (id: string) => void
  /** Wartung/Fälligkeit für Gegenstand anlegen (Admin) */
  onAddFaelligkeit?: (item: EquipmentItem) => void
  onReplace?: (item: EquipmentItem) => void
  /** Sichtbare Haupt-/Unterkategorie (Sticky-Banner) für Dropdown-Scroll beim neuen Eintrag */
  onVisibleSectionChange?: (ctx: {
    mainTitle: string | null
    categoryId: string | null
  }) => void
  /** Nur lesen – keine Bearbeitung/Löschung (z.B. für Kinder/Gäste) */
  readOnly?: boolean
  /** Dynamische Höhe bis zum unteren Bildschirmrand */
  dynamicHeight?: boolean
  /** Schlechtester Fälligkeits-Status pro Ausrüstungs-ID */
  faelligkeitAmpelByEquipmentId?: Map<string, FaelligkeitAmpelStatus>
  /** Fälligkeits-ID pro Ausrüstungs-ID (für Wartung bearbeiten) */
  faelligkeitIdByEquipmentId?: Map<string, string>
  /** Mehrfachauswahl – fehlt sie, gibt es keine Auswahl (nur lesen) */
  selection?: BulkSelection
  /** Meldet die nach Suche und Filter sichtbaren Gegenstände */
  onFilteredItemsChange?: (items: EquipmentItem[]) => void
}

const LONG_PRESS_MS = 500
const LONG_PRESS_MOVE_THRESHOLD = 24
const LONG_PRESS_MENU_WIDTH = 168
const LONG_PRESS_MENU_HEIGHT = 180
const LONG_PRESS_MENU_PADDING = 8
/** Platz unter der letzten Zeile, damit die Auswahlleiste nichts verdeckt */
const AUSWAHLLEISTE_ABSTAND = 96
/** Hervorhebung wie in der Packliste */
const AUSGEWAEHLT_KLASSEN = 'bg-[rgb(237,242,233)] dark:bg-[rgb(38,48,34)]'
const auswahlKnopfId = (itemId: string) => `ausruestung-auswahl-${itemId}`

function clampLongPressMenuPosition(x: number, y: number) {
  const maxX = window.innerWidth - LONG_PRESS_MENU_WIDTH - LONG_PRESS_MENU_PADDING
  const maxY = window.innerHeight - LONG_PRESS_MENU_HEIGHT - LONG_PRESS_MENU_PADDING
  return {
    x: Math.min(Math.max(LONG_PRESS_MENU_PADDING, x), maxX),
    y: Math.min(Math.max(LONG_PRESS_MENU_PADDING, y), maxY),
  }
}

export const EquipmentTable = React.memo(({
  equipmentItems,
  categories,
  mainCategories,
  transportVehicles,
  tags,
  onEdit,
  onDelete,
  onAddFaelligkeit,
  onReplace,
  onVisibleSectionChange,
  readOnly = false,
  dynamicHeight = false,
  faelligkeitAmpelByEquipmentId,
  faelligkeitIdByEquipmentId,
  selection,
  onFilteredItemsChange,
}: EquipmentTableProps) => {
  const te = useTranslations('equipment.table')
  const tmt = useTranslations('equipment.mitreisendenTyp')
  const tc = useTranslations('common')
  const statusLabel = useEquipmentStatusLabel()
  const regelKurzLabel = useRegelKurzLabel()
  const isMobile = useIsMobile()
  const [searchTerm, setSearchTerm] = useState('')
  const [filterMainCategory, setFilterMainCategory] = useState<string>('all')
  const [filterCategory, setFilterCategory] = useState<string>('all')
  const [filterTransport, setFilterTransport] = useState<string>('all')
  const [filterStatus, setFilterStatus] = useState<string[]>(['Normal', 'Immer gepackt'])
  const [filterTag, setFilterTag] = useState<string>('all')
  const [filterStandard, setFilterStandard] = useState<string>('all')
  const [filterLifecycleYear, setFilterLifecycleYear] = useState<LifecycleFilterYear>('all')
  const [filterLifecycleField, setFilterLifecycleField] = useState<LifecycleFilterField>('katalog')
  const lifecycleYears = useMemo(() => {
    const currentYear = Number(todayInAppTimezone().slice(0, 4))
    return lifecycleYearsFromItems(equipmentItems, currentYear)
  }, [equipmentItems])
  const [showFilters, setShowFilters] = useState(false)
  const [openMenuId, setOpenMenuId] = useState<string | null>(null)
  const [openLinksMenuId, setOpenLinksMenuId] = useState<string | null>(null)
  const [longPressMenu, setLongPressMenu] = useState<{
    itemId: string
    x: number
    y: number
  } | null>(null)
  const longPressGestureRef = useRef<{
    itemId: string
    startX: number
    startY: number
    moved: boolean
  } | null>(null)
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const longPressSuppressBackdropCloseUntilRef = useRef(0)

  const clearLongPressTimer = useCallback(() => {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current)
      longPressTimerRef.current = null
    }
  }, [])

  const openLongPressMenuAt = useCallback((itemId: string, x: number, y: number) => {
    longPressSuppressBackdropCloseUntilRef.current = Date.now() + 350
    setLongPressMenu({ itemId, x, y })
  }, [])

  const getLongPressHandlers = useCallback(
    (itemId: string) => ({
      onPointerDown: (e: React.PointerEvent) => {
        if (readOnly || e.pointerType !== 'touch') return
        clearLongPressTimer()
        longPressGestureRef.current = {
          itemId,
          startX: e.clientX,
          startY: e.clientY,
          moved: false,
        }
        longPressTimerRef.current = setTimeout(() => {
          const gesture = longPressGestureRef.current
          if (!gesture || gesture.itemId !== itemId || gesture.moved) return
          openLongPressMenuAt(itemId, gesture.startX, gesture.startY)
          longPressGestureRef.current = null
          clearLongPressTimer()
        }, LONG_PRESS_MS)
      },
      onPointerMove: (e: React.PointerEvent) => {
        const gesture = longPressGestureRef.current
        if (!gesture || e.pointerType !== 'touch' || gesture.itemId !== itemId) return
        const dx = Math.abs(e.clientX - gesture.startX)
        const dy = Math.abs(e.clientY - gesture.startY)
        if (dx > LONG_PRESS_MOVE_THRESHOLD || dy > LONG_PRESS_MOVE_THRESHOLD) {
          gesture.moved = true
          clearLongPressTimer()
        }
      },
      onPointerUp: (e: React.PointerEvent) => {
        if (e.pointerType !== 'touch') return
        clearLongPressTimer()
        if (longPressGestureRef.current?.itemId === itemId) {
          longPressGestureRef.current = null
        }
      },
      onPointerCancel: () => {
        clearLongPressTimer()
        if (longPressGestureRef.current?.itemId === itemId) {
          longPressGestureRef.current = null
        }
      },
    }),
    [readOnly, clearLongPressTimer, openLongPressMenuAt]
  )

  useEffect(() => () => clearLongPressTimer(), [clearLongPressTimer])

  // Get category name by ID
  const getCategoryName = useCallback((categoryId: string) => {
    const category = categories.find(c => c.id === categoryId)
    return category?.titel || tc('unknown')
  }, [categories, tc])

  // Get main category ID by category ID
  const getMainCategoryId = useCallback((categoryId: string) => {
    const category = categories.find(c => c.id === categoryId)
    return category?.hauptkategorie_id || null
  }, [categories])

  const filterCategoriesWithMain = useMemo(() => {
    const mainById = new Map(mainCategories.map((m) => [m.id, m.titel]))
    return categories
      .filter(
        (c) => filterMainCategory === 'all' || c.hauptkategorie_id === filterMainCategory
      )
      .map((c) => ({
        id: c.id,
        titel: c.titel,
        hauptkategorie_id: c.hauptkategorie_id,
        hauptkategorie_titel: mainById.get(c.hauptkategorie_id) ?? tc('unknown'),
        reihenfolge: c.reihenfolge,
      }))
  }, [categories, mainCategories, filterMainCategory, tc])

  useEffect(() => {
    if (filterCategory === 'all' || filterMainCategory === 'all') return
    const cat = categories.find((c) => c.id === filterCategory)
    if (!cat || cat.hauptkategorie_id !== filterMainCategory) {
      setFilterCategory('all')
    }
  }, [filterMainCategory, filterCategory, categories])

  useEffect(() => {
    if (filterLifecycleYear === 'all' || filterLifecycleField !== 'ausgemustert') return
    setFilterStatus((prev) => (prev.includes('Ausgemustert') ? prev : [...prev, 'Ausgemustert']))
  }, [filterLifecycleYear, filterLifecycleField])

  // Get transport name by ID
  const getTransportName = (transportId: string | null) => {
    if (!transportId) return '-'
    const transport = transportVehicles.find(t => t.id === transportId)
    return transport?.name || '-'
  }

  // Get tag names by IDs
  const getTagNames = (item: EquipmentItem) => {
    if (!item.tags || item.tags.length === 0) return []
    return item.tags.map(tag => {
      // Check if tag is an object with id or just a string ID
      const tagId = typeof tag === 'object' ? tag.id : tag
      const foundTag = tags.find(t => t.id === tagId)
      return foundTag?.titel || ''
    }).filter(Boolean)
  }

  // Format weight in kg with German decimal format (2 Nachkommastellen)
  const formatWeight = (weightInKg: number | null) => {
    if (weightInKg === null || weightInKg === undefined) return '-'
    return tc('weightKg', {
      weight: formatNumber(weightInKg, { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
    })
  }

  // Filter and search logic
  const filteredItems = useMemo(() => {
    return equipmentItems.filter(item => {
      // Search filter (title, details, links)
      if (searchTerm) {
        const search = searchTerm.toLowerCase()
        const matchesTitle = item.was.toLowerCase().includes(search)
        const matchesDetails = item.details?.toLowerCase().includes(search) || false
        const matchesLinks = item.links?.some(link => 
          link.url.toLowerCase().includes(search)
        ) || false
        
        if (!matchesTitle && !matchesDetails && !matchesLinks) {
          return false
        }
      }

      // Main category filter
      if (filterMainCategory !== 'all') {
        const itemMainCategoryId = getMainCategoryId(item.kategorie_id)
        if (itemMainCategoryId !== filterMainCategory) {
          return false
        }
      }

      // Category filter
      if (filterCategory !== 'all' && item.kategorie_id !== filterCategory) {
        return false
      }

      // Transport filter
      if (filterTransport !== 'all') {
        if (filterTransport === 'none' && item.transport_id !== null) {
          return false
        }
        if (filterTransport !== 'none' && item.transport_id !== filterTransport) {
          return false
        }
      }

      // Status filter (Multiple Choice)
      if (filterStatus.length > 0 && !filterStatus.includes(item.status)) {
        return false
      }

      // Tag filter
      if (filterTag !== 'all') {
        const itemTagIds = item.tags?.map(t => typeof t === 'object' ? t.id : t) || []
        if (!itemTagIds.includes(filterTag)) {
          return false
        }
      }

      // Standard filter
      if (filterStandard !== 'all') {
        const isStandard = item.is_standard ? 'true' : 'false'
        if (isStandard !== filterStandard) {
          return false
        }
      }

      if (!matchesLifecycleFilter(item, filterLifecycleYear, filterLifecycleField)) {
        return false
      }

      return true
    })
  }, [equipmentItems, searchTerm, filterMainCategory, filterCategory, filterTransport, filterStatus, filterTag, filterStandard, filterLifecycleYear, filterLifecycleField, getMainCategoryId])

  useEffect(() => {
    onFilteredItemsChange?.(filteredItems)
  }, [filteredItems, onFilteredItemsChange])

  const auswahlAktiv = !!selection?.active

  const auswahlBeginnen = (itemId: string) => {
    selection?.start(itemId)
    // Das Menü, das den Fokus hatte, verschwindet – per Tastatur geht es am Auswahlknopf der Zeile weiter
    setTimeout(() => document.getElementById(auswahlKnopfId(itemId))?.focus({ preventScroll: true }), 50)
  }

  const gruppenAuswahl = (ids: string[]): boolean | 'mixed' => {
    const anzahl = ids.filter((id) => selection?.ids.has(id)).length
    return anzahl === 0 ? false : anzahl === ids.length ? true : 'mixed'
  }

  /** Auswahlknopf für eine ganze Kategorie bzw. alle angezeigten Gegenstände */
  const gruppenKnopf = (ids: string[], label: string, verdeckt = false) => {
    if (!auswahlAktiv || ids.length === 0) return null
    const stand = gruppenAuswahl(ids)
    return (
      <span className="pointer-events-auto relative -ml-1 mr-1 flex h-6 w-6 shrink-0" aria-hidden={verdeckt || undefined}>
        <BulkSelectButton
          selected={stand}
          aria-label={label}
          tabIndex={verdeckt ? -1 : undefined}
          onToggle={() => selection?.setMany(ids, stand !== true)}
        />
      </span>
    )
  }

  // Group by main category and then by category, sortiert nach reihenfolge (nicht alphabetisch)
  const groupedItems = useMemo(() => {
    if (filteredItems.length === 0) return []
    const mainCategoryGroups: Record<string, Record<string, EquipmentItem[]>> = {}
    
    filteredItems.forEach(item => {
      const mainCategoryId = getMainCategoryId(item.kategorie_id)
      const categoryId = item.kategorie_id
      const mainId = mainCategoryId ?? 'unknown'
      
      if (!mainCategoryGroups[mainId]) {
        mainCategoryGroups[mainId] = {}
      }
      if (!mainCategoryGroups[mainId][categoryId]) {
        mainCategoryGroups[mainId][categoryId] = []
      }
      mainCategoryGroups[mainId][categoryId].push(item)
    })

    const mainCategoryIds = Object.keys(mainCategoryGroups)
    mainCategoryIds.sort((a, b) => {
      const orderA = mainCategories.find(mc => mc.id === a)?.reihenfolge ?? 999
      const orderB = mainCategories.find(mc => mc.id === b)?.reihenfolge ?? 999
      return orderA - orderB
    })

    return mainCategoryIds.map(mainCategoryId => {
      const categoryGroup = mainCategoryGroups[mainCategoryId]
      if (!categoryGroup) return { mainCategoryId, mainCategoryName: tc('unknown'), categories: [] }
      
      const mainCategory = mainCategories.find(mc => mc.id === mainCategoryId)
      const mainCategoryName = mainCategory?.titel ?? tc('unknown')
      
      const categoryIds = Object.keys(categoryGroup)
      categoryIds.sort((a, b) => {
        const orderA = categories.find(c => c.id === a)?.reihenfolge ?? 999
        const orderB = categories.find(c => c.id === b)?.reihenfolge ?? 999
        return orderA - orderB
      })

      return {
        mainCategoryId,
        mainCategoryName,
        categories: categoryIds.map(categoryId => ({
          categoryId,
          categoryName: getCategoryName(categoryId),
          items: categoryGroup[categoryId] || []
        }))
      }
    })
  }, [filteredItems, getCategoryName, getMainCategoryId, mainCategories, categories, tc])

  // Flache Zeilenliste für Virtualisierung (Hauptkategorie → Kategorie → Items)
  // Eindeutige Keys mit mainCategoryId/categoryId verhindern Geisterzeilen durch Key-Kollisionen
  // Leere Kategorien werden übersprungen (verhindert "Unbekannt (0)"-Zeilen bei Filtern)
  const flatRows = useMemo(() => {
    const rows: Array<
      | { type: 'main-category'; id: string; name: string }
      | { type: 'category'; id: string; categoryId: string; name: string; count: number; itemIds: string[] }
      | { type: 'item'; id: string; item: EquipmentItem }
    > = []
    for (const mainGroup of groupedItems) {
      const mainId = mainGroup.mainCategoryId ?? `main-${mainGroup.mainCategoryName}`
      const categoriesWithItems = mainGroup.categories.filter(g => (g.items?.length ?? 0) > 0)
      if (categoriesWithItems.length === 0) continue // Hauptkategorie ohne Einträge überspringen
      rows.push({ type: 'main-category', id: `main-${mainId}`, name: mainGroup.mainCategoryName })
      for (const group of categoriesWithItems) {
        rows.push({
          type: 'category',
          id: `group-${mainId}-${group.categoryId}`,
          categoryId: group.categoryId,
          name: group.categoryName,
          count: group.items?.length ?? 0,
          itemIds: (group.items ?? []).map((i) => i.id),
        })
        for (const item of group.items ?? []) {
          rows.push({ type: 'item', id: item.id, item })
        }
      }
    }
    return rows
  }, [groupedItems])

  // Konstante Zeilenhöhen – müssen mit estimateSize unten übereinstimmen
  const MAIN_CAT_HEIGHT = 36
  const CATEGORY_HEIGHT = 36
  const ITEM_HEIGHT = 52

  const parentRef = useRef<HTMLDivElement>(null)
  const columnHeaderRef = useRef<HTMLDivElement>(null)
  const [columnHeaderHeight, setColumnHeaderHeight] = useState(44)

  const virtualizer = useVirtualizer({
    count: flatRows.length,
    getScrollElement: () => parentRef.current,
    getItemKey: useCallback((index: number) => flatRows[index]?.id ?? index, [flatRows]),
    estimateSize: (index) => {
      const row = flatRows[index]
      if (!row) return ITEM_HEIGHT
      if (row.type === 'main-category') return MAIN_CAT_HEIGHT
      if (row.type === 'category') return CATEGORY_HEIGHT
      return ITEM_HEIGHT
    },
    overscan: 5,
    paddingEnd: auswahlAktiv ? AUSWAHLLEISTE_ABSTAND : 0,
  })

  // Spaltenkopfhöhe messen für korrekte top-Offsets der Sticky-Bänder.
  // ResizeObserver fängt Layout-Änderungen ab (z. B. Schriftgrößen-Änderungen).
  useEffect(() => {
    const el = columnHeaderRef.current
    if (!el) return
    const measure = () => {
      const h = el.getBoundingClientRect().height
      if (h > 0) setColumnHeaderHeight(h)
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  // Bei Filteränderung: Nach oben scrollen (verhindert leere/verschobene Zeilen)
  const filterKey = `${filterMainCategory}-${filterCategory}-${filterTransport}-${filterStatus.join(',')}-${filterTag}-${filterStandard}-${searchTerm}`
  useEffect(() => {
    const el = parentRef.current
    if (el) el.scrollTop = 0
    virtualizer.measure()
  }, [filterKey, virtualizer])

  useEffect(() => {
    if (!longPressMenu) return
    const el = parentRef.current
    if (!el) return
    const close = () => setLongPressMenu(null)
    el.addEventListener('scroll', close, { passive: true })
    return () => el.removeEventListener('scroll', close)
  }, [longPressMenu])

  const longPressMenuItem = longPressMenu
    ? equipmentItems.find((i) => i.id === longPressMenu.itemId)
    : null

  // Vorberechnete Zeilen-Startpositionen (deterministisch, da estimateSize fix ist)
  const rowStarts = useMemo(() => {
    const starts: number[] = []
    let cur = 0
    for (const r of flatRows) {
      starts.push(cur)
      cur += r.type === 'main-category' || r.type === 'category' ? MAIN_CAT_HEIGHT : ITEM_HEIGHT
    }
    return starts
  }, [flatRows])

  // Aktive Hauptkategorie/Kategorie + Push-Offsets aus dem aktuellen Scroll.
  //
  // Geometrie: Die Sticky-Bänder werden als `position: sticky` direkt nach dem
  // Spaltenkopf gerendert (ohne Flow-Platz dank `margin-bottom: -height`). Sie
  // pinnen visuell bei `top: columnHeaderHeight` (Hauptkat) bzw.
  // `top: columnHeaderHeight + MAIN_CAT_HEIGHT` (Kategorie).
  //
  // Aktivierungs-Schwellwerte (gleicher Container-Y wie virtualisierte Zeilen):
  //   - Hauptkat aktiv, sobald rowStarts[i] <= scrollOffset
  //   - Kategorie aktiv, sobald rowStarts[i] <= scrollOffset + MAIN_CAT_HEIGHT
  //
  // Push-Effekt: Nähert sich die nächste Haupt-/Kategorie-Zeile dem aktuellen
  // Banner, schieben wir das Banner per `transform: translateY(pushY)` nach oben
  // hinter den Spaltenkopf. Im steady state ist `pushY === 0`, sodass keine
  // React-getriebene Position-Änderung pro Scroll-Frame nötig ist – das Browser-
  // sticky übernimmt → kein Zittern.
  const stickyState = useMemo<{
    main: { name: string; pushY: number } | null
    category: { categoryId: string; name: string; count: number; itemIds: string[]; pushY: number } | null
  }>(() => {
    if (flatRows.length === 0) return { main: null, category: null }

    const scrollOffset = virtualizer.scrollOffset ?? 0
    const mainBannerY = scrollOffset
    const categoryBannerY = scrollOffset + MAIN_CAT_HEIGHT

    let activeMainIdx = -1
    let nextMainIdx = -1
    for (let i = 0; i < flatRows.length; i++) {
      const row = flatRows[i]
      const start = rowStarts[i]
      if (!row || start === undefined) continue
      if (row.type !== 'main-category') continue
      if (start <= mainBannerY) {
        activeMainIdx = i
      } else {
        nextMainIdx = i
        break
      }
    }

    if (activeMainIdx === -1) return { main: null, category: null }

    const activeMainRow = flatRows[activeMainIdx]
    if (!activeMainRow || activeMainRow.type !== 'main-category') {
      return { main: null, category: null }
    }

    let mainPushY = 0
    if (nextMainIdx !== -1) {
      const nextStart = rowStarts[nextMainIdx]
      if (nextStart !== undefined) {
        const distance = nextStart - mainBannerY
        if (distance < MAIN_CAT_HEIGHT) {
          mainPushY = distance - MAIN_CAT_HEIGHT // negativ -> nach oben aus Sicht
        }
      }
    }

    // Kategorie-Sticky: nur Kategorien innerhalb der aktiven Hauptkategorie
    const categoryEndBoundary = nextMainIdx === -1 ? flatRows.length : nextMainIdx
    let activeCategoryIdx = -1
    let nextCategoryIdx = -1
    for (let i = activeMainIdx + 1; i < categoryEndBoundary; i++) {
      const row = flatRows[i]
      const start = rowStarts[i]
      if (!row || start === undefined) continue
      if (row.type !== 'category') continue
      if (start <= categoryBannerY) {
        activeCategoryIdx = i
      } else {
        nextCategoryIdx = i
        break
      }
    }

    let categoryData: { categoryId: string; name: string; count: number; itemIds: string[]; pushY: number } | null = null
    if (activeCategoryIdx !== -1) {
      const activeCategoryRow = flatRows[activeCategoryIdx]
      if (activeCategoryRow && activeCategoryRow.type === 'category') {
        // Push-Boundary: nächste Kategorie im selben Main, sonst nächste Main
        // (next Main-Row passiert ebenfalls die Kategorie-Sticky-Position).
        let pushBoundary: number | null = null
        if (nextCategoryIdx !== -1) {
          pushBoundary = rowStarts[nextCategoryIdx] ?? null
        } else if (nextMainIdx !== -1) {
          pushBoundary = rowStarts[nextMainIdx] ?? null
        }

        let categoryPushY = 0
        if (pushBoundary !== null) {
          const distance = pushBoundary - categoryBannerY
          if (distance < CATEGORY_HEIGHT) {
            categoryPushY = distance - CATEGORY_HEIGHT
          }
        }
        categoryData = {
          categoryId: activeCategoryRow.categoryId,
          name: activeCategoryRow.name,
          count: activeCategoryRow.count,
          itemIds: activeCategoryRow.itemIds,
          pushY: categoryPushY,
        }
      }
    }

    return {
      main: { name: activeMainRow.name, pushY: mainPushY },
      category: categoryData,
    }
  }, [flatRows, rowStarts, virtualizer.scrollOffset])

  useEffect(() => {
    if (!onVisibleSectionChange) return
    onVisibleSectionChange({
      mainTitle: stickyState.main?.name ?? null,
      categoryId: stickyState.category?.categoryId ?? null,
    })
  }, [stickyState.main?.name, stickyState.category?.categoryId, onVisibleSectionChange])

  // Feste Spaltenbreiten: was, transport, gewicht, anzahl, status, abreise, gepacktFuer, details, tags, links, jahr, actions
  // Details und Tags teilen sich freien Platz in breiten Fenstern
  // Auf dem Smartphone etwas breitere Tags-Spalte und genügend Platz für Links
  const gridCols = isMobile
    ? '220px 110px 90px 48px 160px 48px 150px 260px 220px 56px 52px 48px'
    : '220px 120px 90px 48px 160px 48px 150px minmax(260px,2fr) minmax(220px,1fr) 48px 52px 44px'

  // Spalten-Ausrichtung für saubere vertikale Linien (Header und Body identisch)
  const colAlign = {
    was: 'text-left',
    transport: 'text-left',
    gewicht: 'text-right justify-end', // Zahlen rechts
    anzahl: 'text-center',
    status: 'text-left',
    abreise: 'text-center',
    gepacktFuer: 'text-left',
    details: 'text-left',
    tags: 'text-left',
    links: 'text-left',
    jahr: 'text-center',
    actions: 'text-left',
  }

  // Status badge colors
  const getStatusColor = (status: string) => {
    switch (status) {
      case 'Normal':
        return 'bg-gray-100 text-gray-800 dark:bg-muted dark:text-foreground'
      case 'Immer gepackt':
        return 'bg-green-100 text-green-800 dark:bg-green-950/70 dark:text-green-200'
      case 'Fest Installiert':
        return 'bg-purple-100 text-purple-800 dark:bg-purple-950/70 dark:text-purple-200'
      case 'Ausgemustert':
        return 'bg-red-100 text-red-800 dark:bg-red-950/70 dark:text-red-200'
      default:
        return 'bg-gray-100 text-gray-800 dark:bg-muted dark:text-foreground'
    }
  }

  // Standard-Statusfilter: Normal & Immer gepackt aktiv
  const defaultStatusFilter = ['Normal', 'Immer gepackt']
  const isDefaultStatusFilter =
    filterStatus.length === defaultStatusFilter.length &&
    defaultStatusFilter.every((s) => filterStatus.includes(s))
  return (
    <div className={cn(
      "space-y-4",
      dynamicHeight && "flex flex-col h-full min-h-0 min-w-0"
    )}>
      {/* Search and Filters - overflow-x-auto auf Mobile falls Filter zu breit */}
      <div className={cn(
        "space-y-4 bg-card border rounded-lg p-4 min-w-0 overflow-x-auto shadow-sm",
        RAHMEN_BREITE,
        dynamicHeight && "flex-shrink-0"
      )}>
        {/* Search Bar */}
        <div className="flex gap-2">
          <div className="flex-1 relative">
            <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder={te('search')}
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="pl-10"
            />
          </div>
          <Button aria-label={te('toggleFilters')}
            variant={showFilters ? "default" : "outline"}
            size="icon"
            onClick={() => setShowFilters(!showFilters)}
          >
            <Filter className="h-4 w-4" />
          </Button>
        </div>

        {/* Filter Dropdowns */}
        {showFilters && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="flex flex-col gap-2">
              <Label className="h-5 flex items-center">{te('mainCategory')}</Label>
              <Select value={filterMainCategory} onValueChange={setFilterMainCategory}>
                <SelectTrigger>
                  <SelectValue placeholder={te('all')} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{te('all')}</SelectItem>
                  {mainCategories.map(mc => (
                    <SelectItem key={mc.id} value={mc.id}>
                      {mc.titel}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="flex flex-col gap-2">
              <Label className="h-5 flex items-center">{te('category')}</Label>
              <Select value={filterCategory} onValueChange={setFilterCategory}>
                <SelectTrigger>
                  <SelectValue placeholder={te('all')} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{te('all')}</SelectItem>
                  <CategorySelectGroupedItems
                    categories={filterCategoriesWithMain}
                    mainCategories={mainCategories}
                  />
                </SelectContent>
              </Select>
            </div>

            <div className="flex flex-col gap-2">
              <Label className="h-5 flex items-center">{te('transport')}</Label>
              <Select value={filterTransport} onValueChange={setFilterTransport}>
                <SelectTrigger>
                  <SelectValue placeholder={te('all')} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{te('all')}</SelectItem>
                  <SelectItem value="none">{te('noTransport')}</SelectItem>
                  {transportVehicles.map(tv => (
                    <SelectItem key={tv.id} value={tv.id}>
                      {tv.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="flex flex-col gap-2">
              <Label className="h-5 flex items-center">{te('tags')}</Label>
              <Select value={filterTag} onValueChange={setFilterTag}>
                <SelectTrigger>
                  <SelectValue placeholder={te('all')} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{te('all')}</SelectItem>
                  {tags.map(t => (
                    <SelectItem key={t.id} value={t.id}>
                      {t.titel}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="flex flex-col gap-2">
              <Label className="h-5 flex items-center gap-1.5">
                <Star
                  className="h-3.5 w-3.5 shrink-0"
                  style={{ color: 'rgb(230,126,34)', fill: 'rgb(230,126,34)' }}
                />
                {te('standard')}
              </Label>
              <Select value={filterStandard} onValueChange={setFilterStandard}>
                <SelectTrigger>
                  <SelectValue placeholder={te('all')} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{te('all')}</SelectItem>
                  <SelectItem value="true">{te('onlyStandard')}</SelectItem>
                  <SelectItem value="false">{te('noStandard')}</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="flex flex-col gap-2">
              <Label className="h-5 flex items-center">{te('year')}</Label>
              <Select
                value={filterLifecycleYear === 'all' ? 'all' : String(filterLifecycleYear)}
                onValueChange={(v) =>
                  setFilterLifecycleYear(v === 'all' ? 'all' : Number(v))
                }
              >
                <SelectTrigger>
                  <SelectValue placeholder={te('allYears')} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{te('allYears')}</SelectItem>
                  {lifecycleYears.map((year) => (
                    <SelectItem key={year} value={String(year)}>
                      {year}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="flex flex-col gap-2">
              <Label className="h-5 flex items-center">{te('yearRefersTo')}</Label>
              <Select
                value={filterLifecycleField}
                onValueChange={(v) => setFilterLifecycleField(v as LifecycleFilterField)}
                disabled={filterLifecycleYear === 'all'}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="katalog">{te('lifecycle.katalog')}</SelectItem>
                  <SelectItem value="ausgemustert">{te('lifecycle.ausgemustert')}</SelectItem>
                  <SelectItem value="angeschafft">{te('lifecycle.angeschafft')}</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="md:col-span-3 flex flex-col gap-2">
              <Label className="h-5 flex items-center">{te('statusMulti')}</Label>
              <div className="flex flex-wrap gap-3">
                {['Normal', 'Immer gepackt', 'Fest Installiert', 'Ausgemustert'].map(status => (
                  <label key={status} className="flex items-center gap-2 cursor-pointer text-sm bg-background border rounded-md px-3 py-1.5 hover:bg-muted/50">
                    <Checkbox
                      checked={filterStatus.includes(status)}
                      onCheckedChange={(checked) => {
                        if (checked) {
                          setFilterStatus([...filterStatus, status])
                        } else {
                          setFilterStatus(filterStatus.filter(s => s !== status))
                        }
                      }}
                      className="h-4 w-4"
                    />
                    {statusLabel(status)}
                  </label>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Results Count */}
        <div className="text-sm text-muted-foreground flex items-center justify-between">
          <div>
            {te('count', { shown: filteredItems.length, total: equipmentItems.length })}
            {(searchTerm ||
              filterMainCategory !== 'all' ||
              filterCategory !== 'all' ||
              filterTransport !== 'all' ||
              !isDefaultStatusFilter ||
              filterTag !== 'all' ||
              filterStandard !== 'all' ||
              filterLifecycleYear !== 'all') && (
              <Button
                variant="link"
                size="sm"
                className="ml-2 h-auto p-0"
                onClick={() => {
                  setSearchTerm('')
                  setFilterMainCategory('all')
                  setFilterCategory('all')
                  setFilterTransport('all')
                  setFilterStatus(['Normal', 'Immer gepackt'])
                  setFilterTag('all')
                  setFilterStandard('all')
                  setFilterLifecycleYear('all')
                  setFilterLifecycleField('katalog')
                }}
              >
                {te('resetFilters')}
              </Button>
            )}
          </div>
        </div>
      </div>

      {/* Tabelle - virtualisiert, weißer Hintergrund. overflow-x-auto für horizontales Scrollen auf Mobile */}
      {/* tabIndex + region: horizontal per Tastatur scrollbar (axe scrollable-region-focusable, #259) */}
      <div
        role="region"
        aria-label={te('tableLabel')}
        tabIndex={0}
        className={cn(
          "border rounded-lg min-w-0 bg-card overflow-x-auto overflow-y-hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          dynamicHeight && "flex-1 min-h-0 flex flex-col"
        )}
      >
        <div className="flex-1 min-h-0 min-w-0 flex flex-col min-w-[1500px]">
          <div className="min-w-[1500px] flex flex-col flex-1 min-h-0">
            {/* Scrollbarer Bereich für Datenzeilen */}
            <div
              ref={parentRef}
              className={cn(
                'overflow-y-auto overflow-x-hidden',
                dynamicHeight ? 'flex-1 min-h-0' : 'h-[600px]',
                !dynamicHeight && 'min-h-[200px]'
              )}
            >
              {/* Tabellenkopf – bleibt beim vertikalen Scrollen sichtbar (im selben Scroll-Container) */}
              <div
                ref={columnHeaderRef}
                className="grid gap-px bg-border border-b bg-muted sticky top-0 z-20"
                style={{ gridTemplateColumns: gridCols }}
              >
                <div className={cn('px-4 font-medium text-sm flex items-center', colAlign.was)}>
                  {gruppenKnopf(filteredItems.map((i) => i.id), te('selectAll'))}
                  {te('col.was')}
                </div>
                <div className={`px-4 py-3 font-medium text-sm ${colAlign.transport}`}>{te('col.transport')}</div>
                <div className={`px-4 py-3 font-medium text-sm ${colAlign.gewicht}`}>{te('col.gewicht')}</div>
                <div className={`px-4 py-3 font-medium text-sm ${colAlign.anzahl}`}>{te('col.anzahl')}</div>
                <div className={`px-4 py-3 font-medium text-sm ${colAlign.status}`}>{te('col.status')}</div>
                <div className={`px-2 py-3 font-medium text-sm ${colAlign.abreise}`} title={te('col.abreiseTitle')}>{te('col.abreise')}</div>
                <div className={`px-4 py-3 font-medium text-sm ${colAlign.gepacktFuer}`}>{te('col.gepacktFuer')}</div>
                <div className={`px-4 py-3 font-medium text-sm ${colAlign.details}`}>{te('col.details')}</div>
                <div className={`px-4 py-3 font-medium text-sm ${colAlign.tags}`}>{te('col.tags')}</div>
                <div className={`px-4 py-3 font-medium text-sm ${colAlign.links}`}>{te('col.links')}</div>
                <div className={`px-2 py-3 font-medium text-sm ${colAlign.jahr}`}>{te('col.jahr')}</div>
                <div className={`px-1 py-3 font-medium text-sm sticky right-0 z-25 bg-muted ${colAlign.actions}`}></div>
              </div>
              {flatRows.length === 0 ? (
                <BrandEmptyState
                  className="min-h-[40vh]"
                  illustration={
                    equipmentItems.length === 0 ? (
                      <GearEmptyIllustration className={EMPTY_ILLUSTRATION_CLASS} />
                    ) : (
                      <SearchEmptyIllustration className={EMPTY_ILLUSTRATION_CLASS} />
                    )
                  }
                  title={
                    equipmentItems.length === 0
                      ? te('emptyTitle')
                      : tc('noMatches')
                  }
                  description={
                    equipmentItems.length === 0
                      ? te('emptyDescription')
                      : te('noMatchDescription')
                  }
                />
              ) : (
                <>
                  {/* Sticky-Bänder Hauptkategorie + Kategorie als native CSS-Sticky.
                      `margin-bottom: -<height>` neutralisiert den Flow-Platz, sodass die
                      virtualisierten Zeilen direkt nach dem Spaltenkopf beginnen (kein
                      doppeltes Rendering). Der Browser-Compositor übernimmt die Pin-Position
                      → kein Zittern beim Scrollen. Nur für den Push-Effekt (wenn die nächste
                      Hauptkat/Kategorie das aktuelle Banner verdrängt) wird per
                      `transform: translateY(pushY)` nach oben hinter den Spaltenkopf (z:20)
                      geschoben – im steady state ist `pushY === 0`. */}
                  {stickyState.main && (
                    <div
                      className="sticky z-[19] flex items-center bg-primary text-white font-bold text-base px-4 pointer-events-none"
                      style={{
                        top: columnHeaderHeight,
                        height: MAIN_CAT_HEIGHT,
                        marginBottom: -MAIN_CAT_HEIGHT,
                        transform:
                          stickyState.main.pushY !== 0
                            ? `translate3d(0, ${stickyState.main.pushY}px, 0)`
                            : undefined,
                        willChange: 'transform',
                      }}
                    >
                      {stickyState.main.name}
                    </div>
                  )}
                  {stickyState.category && (
                    <div
                      className="sticky z-[18] flex items-center bg-muted font-semibold px-4 pointer-events-none"
                      style={{
                        top: columnHeaderHeight + MAIN_CAT_HEIGHT,
                        height: CATEGORY_HEIGHT,
                        marginBottom: -CATEGORY_HEIGHT,
                        transform:
                          stickyState.category.pushY !== 0
                            ? `translate3d(0, ${stickyState.category.pushY}px, 0)`
                            : undefined,
                        willChange: 'transform',
                      }}
                    >
                      {gruppenKnopf(
                        stickyState.category.itemIds,
                        te('selectCategory', { name: stickyState.category.name })
                      )}
                      {stickyState.category.name} ({stickyState.category.count})
                    </div>
                  )}
                  <div
                    className="relative w-full"
                    style={{ height: `${virtualizer.getTotalSize()}px` }}
                  >
                  {virtualizer.getVirtualItems().map((virtualRow) => {
                    const row = flatRows[virtualRow.index]
                    if (!row) return null
                    const size = virtualRow.size
                    const translateY = virtualRow.start

                    if (row.type === 'main-category') {
                      return (
                        <div
                          key={row.id}
                          className="absolute left-0 right-0 flex items-center bg-primary text-white font-bold text-base px-4 isolate"
                          style={{ height: size, top: 0, transform: `translate3d(0,${translateY}px,0)` }}
                        >
                          {row.name}
                        </div>
                      )
                    }
                    if (row.type === 'category') {
                      return (
                        <div
                          key={row.id}
                          className="absolute left-0 right-0 flex items-center bg-muted/70 font-semibold px-4 isolate"
                          style={{ height: size, top: 0, transform: `translate3d(0,${translateY}px,0)` }}
                        >
                          {/* Unter dem Sticky-Band derselben Kategorie liegt der Knopf dort */}
                          {gruppenKnopf(
                            row.itemIds,
                            te('selectCategory', { name: row.name }),
                            stickyState.category?.categoryId === row.categoryId
                          )}
                          {row.name} ({row.count})
                        </div>
                      )
                    }
                    const item = row.item
                    const leftMenuId = `links:${item.id}`
                    const leftMenuOpen = openMenuId === leftMenuId
                    const ausgewaehlt = auswahlAktiv && !!selection?.ids.has(item.id)
                    const longPressHandlers = !readOnly && !auswahlAktiv ? getLongPressHandlers(item.id) : {}

                    /** Einträge des Drei-Punkte-Menüs – identisch links (Hover) und rechts */
                    const menuItems = (
                      <>
                        <DropdownMenuItem
                          onSelect={() => {
                            setOpenMenuId(null)
                            onEdit(item)
                          }}
                        >
                          <Pencil className="h-4 w-4 mr-2" />
                          {tc('edit')}
                        </DropdownMenuItem>
                        {selection && (
                          <DropdownMenuItem
                            onSelect={() => {
                              setOpenMenuId(null)
                              auswahlBeginnen(item.id)
                            }}
                          >
                            <CircleCheck className="h-4 w-4 mr-2" />
                            {te('select')}
                          </DropdownMenuItem>
                        )}
                        {onAddFaelligkeit && (
                          <DropdownMenuItem
                            onSelect={() => {
                              setOpenMenuId(null)
                              onAddFaelligkeit(item)
                            }}
                          >
                            <Wrench className="h-4 w-4 mr-2" />
                            {faelligkeitIdByEquipmentId?.has(item.id)
                              ? te('editWartung')
                              : te('addWartung')}
                          </DropdownMenuItem>
                        )}
                        {onReplace && item.status !== 'Ausgemustert' && (
                          <DropdownMenuItem
                            onSelect={() => {
                              setOpenMenuId(null)
                              onReplace(item)
                            }}
                          >
                            <RefreshCw className="h-4 w-4 mr-2" />
                            {te('replace')}
                          </DropdownMenuItem>
                        )}
                        <DropdownMenuItem
                          onSelect={() => {
                            setOpenMenuId(null)
                            onDelete(item.id)
                          }}
                          className="text-destructive"
                        >
                          <Trash2 className="h-4 w-4 mr-2" />
                          {tc('delete')}
                        </DropdownMenuItem>
                      </>
                    )

                    const rowInner = (
                      <div
                        className={cn(
                          'group absolute left-0 right-0 grid gap-px border-b border-border/50 isolate select-none touch-manipulation [touch-callout:none]',
                          ausgewaehlt ? AUSGEWAEHLT_KLASSEN : 'bg-card hover:bg-muted/30',
                          auswahlAktiv && 'cursor-pointer'
                        )}
                        onClick={auswahlAktiv ? () => selection?.toggle(item.id) : undefined}
                        style={{
                          height: size,
                          top: 0,
                          transform: `translate3d(0,${translateY}px,0)`,
                          gridTemplateColumns: gridCols,
                          WebkitTouchCallout: 'none',
                        }}
                        title={!readOnly && !auswahlAktiv ? te('longPressHint') : undefined}
                        onContextMenu={(e) => {
                          if (readOnly) return
                          e.preventDefault()
                        }}
                        {...longPressHandlers}
                      >
                        <div className={`px-4 py-2 text-sm flex items-center gap-2 ${colAlign.was}`}>
                          {/* Fester Platz für den Stern; bei Hover überlagert ihn das Menü (#476) – kein Layout-Sprung */}
                          <span className="relative flex h-4 w-4 flex-shrink-0 items-center justify-center">
                            {auswahlAktiv && (
                              <BulkSelectButton
                                id={auswahlKnopfId(item.id)}
                                selected={ausgewaehlt}
                                aria-label={te('selectItem', { name: item.was })}
                                onToggle={() => selection?.toggle(item.id)}
                              />
                            )}
                            {item.is_standard && !auswahlAktiv && (
                              <Star
                                className={cn(
                                  'h-4 w-4',
                                  !readOnly && '[@media(hover:hover)]:group-hover:invisible',
                                  leftMenuOpen && 'invisible'
                                )}
                                style={{ color: 'rgb(230,126,34)', fill: 'rgb(230,126,34)' }}
                              />
                            )}
                            {!readOnly && !auswahlAktiv && (
                              <DropdownMenu
                                open={leftMenuOpen}
                                onOpenChange={(o) => setOpenMenuId(o ? leftMenuId : null)}
                              >
                                <DropdownMenuTrigger asChild>
                                  {/* Maus-Abkürzung; per Tastatur ist das Menü rechts erreichbar */}
                                  <Button
                                    data-testid="zeilenmenue-links"
                                    aria-label={te('moreActionsFor', { name: item.was })}
                                    tabIndex={-1}
                                    variant="ghost"
                                    size="sm"
                                    className={cn(
                                      'absolute left-1/2 top-1/2 h-7 w-7 min-w-7 -translate-x-1/2 -translate-y-1/2 p-0',
                                      leftMenuOpen ? 'visible' : 'invisible [@media(hover:hover)]:group-hover:visible'
                                    )}
                                  >
                                    <MoreVertical className="h-4 w-4" />
                                  </Button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="start">{menuItems}</DropdownMenuContent>
                              </DropdownMenu>
                            )}
                          </span>
                          <span>{item.was}</span>
                          {(() => {
                            const ampel = faelligkeitAmpelByEquipmentId?.get(item.id)
                            if (!ampel || ampel === 'ok' || ampel === 'nur_info') return null
                            return <FaelligkeitAmpelBadge status={ampel} compact />
                          })()}
                        </div>
                        <div className={`px-4 py-2 text-sm flex items-center ${colAlign.transport}`}>{getTransportName(item.transport_id)}</div>
                        <div className={`px-4 py-2 text-sm flex items-center gap-1.5 ${colAlign.gewicht}`}>
                          {item.in_pauschale_inbegriffen && (item.einzelgewicht == null || item.einzelgewicht === 0) ? (
                            <span className="inline-flex items-center rounded bg-emerald-100 text-emerald-800 px-1.5 py-0.5 text-xs" title={te('inPauschale')}>
                              {te('pauschShort')}
                            </span>
                          ) : (
                            formatWeight(item.einzelgewicht)
                          )}
                        </div>
                        <div className={`px-4 py-2 text-sm flex items-center justify-center gap-1 ${colAlign.anzahl}`}>
                          {item.mengenregel ? (
                            <span
                              className="inline-flex items-center gap-1 text-muted-foreground"
                              title={te('dynamicRule', { rule: regelKurzLabel(item.mengenregel) })}
                            >
                              <Sigma className="h-3.5 w-3.5" />
                            </span>
                          ) : (
                            <span>{item.standard_anzahl}</span>
                          )}
                        </div>
                        <div className={`px-4 py-2 flex items-center ${colAlign.status}`}>
                          <span className={`inline-flex items-center px-2 py-1 rounded-full text-xs font-medium whitespace-nowrap ${getStatusColor(item.status)}`}>
                            {statusLabel(item.status)}
                          </span>
                        </div>
                        <div className={`px-2 py-2 flex items-center justify-center text-center ${colAlign.abreise}`} title={item.erst_abreisetag_gepackt ? te('abreiseOnly') : ''}>
                          {item.erst_abreisetag_gepackt ? (
                            <span className="inline-flex items-center rounded bg-amber-100 text-amber-800 px-1.5 py-0.5 text-xs">{te('abreiseShort')}</span>
                          ) : (
                            <span className="w-6 block" />
                          )}
                        </div>
                        <div className={`px-4 py-2 text-sm flex items-center whitespace-nowrap ${colAlign.gepacktFuer}`}>
                          {item.mitreisenden_typ === 'pauschal' ? (
                            <span title={tmt('pauschal.title')}>{tmt('pauschal.label')}</span>
                          ) : item.mitreisenden_typ === 'alle' ? (
                            <span title={tmt('alle.title')}>{tmt('alle.label')}</span>
                          ) : (
                            <span title={tmt('ausgewaehlte.title')}>{tmt('ausgewaehlte.label')}</span>
                          )}
                        </div>
                        <div className={`px-4 py-2 text-sm text-muted-foreground min-w-0 flex items-center ${colAlign.details}`} title={item.details || ''}>
                          <span className="truncate">{item.details || '-'}</span>
                        </div>
                        <div className={`px-4 py-2 flex items-center ${colAlign.tags}`}>
                          <div className="flex flex-wrap gap-1.5 pb-2">
                            {getTagNames(item).map((tagName, idx) => (
                              <span key={idx} className="inline-flex items-center px-2 py-0.5 rounded text-xs bg-blue-100 text-blue-800">
                                {tagName}
                              </span>
                            ))}
                          </div>
                        </div>
                        <div
                          className={`px-4 py-2 flex items-center ${colAlign.links}`}
                          onPointerDown={(e) => e.stopPropagation()}
                          onClick={item.links?.length ? (e) => e.stopPropagation() : undefined}
                        >
                          {item.links && item.links.length > 0 ? (
                            <DropdownMenu open={openLinksMenuId === item.id} onOpenChange={(o) => setOpenLinksMenuId(o ? item.id : null)}>
                              <DropdownMenuTrigger asChild>
                                <Button variant="ghost" size="sm" className="h-8 w-8 p-0">
                                  <ExternalLink className="h-4 w-4" style={{ color: 'rgb(230,126,34)', fill: 'rgb(230,126,34)' }} />
                                </Button>
                              </DropdownMenuTrigger>
                              <DropdownMenuContent align="end">
                                {item.links.map((link, idx) => (
                                  <DropdownMenuItem
                                    key={idx}
                                    onSelect={() => {
                                      setOpenLinksMenuId(null)
                                      window.open(link.url, '_blank')
                                    }}
                                    className="cursor-pointer"
                                  >
                                    <ExternalLink className="h-3 w-3 mr-2" style={{ color: 'rgb(230,126,34)', fill: 'rgb(230,126,34)' }} />
                                    {link.url.length > 40 ? link.url.substring(0, 40) + '...' : link.url}
                                  </DropdownMenuItem>
                                ))}
                              </DropdownMenuContent>
                            </DropdownMenu>
                          ) : null}
                        </div>
                        <div className={`px-2 py-2 text-sm text-muted-foreground tabular-nums flex items-center justify-center ${colAlign.jahr}`}>
                          {anschaffungsjahr(item.anschaffungsdatum) ?? ''}
                        </div>
                        <div
                          className={cn(
                            'px-1 py-2 sticky right-0 z-25 flex items-center justify-center',
                            ausgewaehlt
                              ? AUSGEWAEHLT_KLASSEN
                              : 'bg-card group-hover:[background-color:color-mix(in_srgb,hsl(var(--muted))_30%,hsl(var(--card)))]',
                            colAlign.actions
                          )}
                          onPointerDown={(e) => e.stopPropagation()}
                        >
                          {!readOnly && !auswahlAktiv && (
                          <DropdownMenu open={openMenuId === item.id} onOpenChange={(o) => setOpenMenuId(o ? item.id : null)}>
                            <DropdownMenuTrigger asChild>
                              <Button aria-label={te('moreActionsFor', { name: item.was })} variant="ghost" size="sm" className="h-7 w-7 min-w-7 p-0">
                                <MoreVertical className="h-4 w-4" />
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                              {menuItems}
                            </DropdownMenuContent>
                          </DropdownMenu>
                          )}
                        </div>
                      </div>
                    )

                    return <React.Fragment key={row.id}>{rowInner}</React.Fragment>
                  })}
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      </div>

      {longPressMenu &&
        longPressMenuItem &&
        typeof document !== 'undefined' &&
        createPortal(
          (() => {
            const { x, y } = clampLongPressMenuPosition(longPressMenu.x, longPressMenu.y)
            return (
              <>
                <div
                  className="fixed inset-0 z-50"
                  aria-hidden
                  onClick={() => {
                    if (Date.now() < longPressSuppressBackdropCloseUntilRef.current) return
                    setLongPressMenu(null)
                  }}
                  onContextMenu={(e) => e.preventDefault()}
                />
                <div
                  className="fixed z-50 min-w-[8rem] overflow-hidden rounded-md border bg-popover p-1 text-popover-foreground shadow-md animate-in fade-in-0 zoom-in-95"
                  style={{ left: x, top: y }}
                  role="menu"
                >
                  <button
                    type="button"
                    role="menuitem"
                    className="relative flex w-full cursor-default select-none items-center rounded-sm px-2 py-1.5 text-sm outline-none hover:bg-accent hover:text-accent-foreground"
                    onClick={() => {
                      setLongPressMenu(null)
                      onEdit(longPressMenuItem)
                    }}
                  >
                    <Pencil className="h-4 w-4 mr-2" />
                    {tc('edit')}
                  </button>
                  {selection && (
                    <button
                      type="button"
                      role="menuitem"
                      className="relative flex w-full cursor-default select-none items-center rounded-sm px-2 py-1.5 text-sm outline-none hover:bg-accent hover:text-accent-foreground"
                      onClick={() => {
                        setLongPressMenu(null)
                        auswahlBeginnen(longPressMenuItem.id)
                      }}
                    >
                      <CircleCheck className="h-4 w-4 mr-2" />
                      {te('select')}
                    </button>
                  )}
                  {onAddFaelligkeit && (
                    <button
                      type="button"
                      role="menuitem"
                      className="relative flex w-full cursor-default select-none items-center rounded-sm px-2 py-1.5 text-sm outline-none hover:bg-accent hover:text-accent-foreground"
                      onClick={() => {
                        setLongPressMenu(null)
                        onAddFaelligkeit(longPressMenuItem)
                      }}
                    >
                      <Wrench className="h-4 w-4 mr-2" />
                      {faelligkeitIdByEquipmentId?.has(longPressMenuItem.id)
                        ? te('editWartung')
                        : te('addWartung')}
                    </button>
                  )}
                  {onReplace && longPressMenuItem.status !== 'Ausgemustert' && (
                    <button
                      type="button"
                      role="menuitem"
                      className="relative flex w-full cursor-default select-none items-center rounded-sm px-2 py-1.5 text-sm outline-none hover:bg-accent hover:text-accent-foreground"
                      onClick={() => {
                        setLongPressMenu(null)
                        onReplace(longPressMenuItem)
                      }}
                    >
                      <RefreshCw className="h-4 w-4 mr-2" />
                      {te('replace')}
                    </button>
                  )}
                  <button
                    type="button"
                    role="menuitem"
                    className="relative flex w-full cursor-default select-none items-center rounded-sm px-2 py-1.5 text-sm outline-none text-destructive hover:bg-accent hover:text-destructive"
                    onClick={() => {
                      setLongPressMenu(null)
                      onDelete(longPressMenuItem.id)
                    }}
                  >
                    <Trash2 className="h-4 w-4 mr-2" />
                    {tc('delete')}
                  </button>
                </div>
              </>
            )
          })(),
          document.body
        )}
    </div>
  )
})

EquipmentTable.displayName = 'EquipmentTable'
