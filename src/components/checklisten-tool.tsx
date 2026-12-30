'use client'

import { apiFehlertext } from '@/lib/api-fehlertext'
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { ChecklistenSkeleton } from '@/components/checklisten-skeleton'
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
  useDroppable,
} from '@dnd-kit/core'
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable'
import { DND_ACCESSIBILITY_DE } from '@/lib/dnd-a11y'
import { CSS } from '@dnd-kit/utilities'
import type { ChecklisteEintrag, ChecklisteMitStruktur } from '@/lib/db/types'
import { useAuth } from '@/components/auth-provider'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Checkbox } from '@/components/ui/checkbox'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { BrandEmptyState } from '@/components/brand-empty-state'
import { EinklappZeile, ZEILE_AUF_MS, ZEILE_ZU_MS, type ZeilenBewegung } from '@/components/einklapp-zeile'
import { ListTile } from '@/components/list-tile'
import { BrandFab } from '@/components/brand-fab'
import {
  ChecklistEmptyIllustration,
  EMPTY_ILLUSTRATION_CLASS,
  SuccessEmptyIllustration,
} from '@/components/brand-empty-illustrations'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { ResponsiveModal } from '@/components/ui/responsive-modal'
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
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import {
  ArrowLeft,
  Eye,
  EyeOff,
  GripVertical,
  MoreVertical,
  Printer,
  Pencil,
  Plus,
  Trash2,
  ListChecks,
  RotateCcw,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { useToast } from '@/hooks/use-toast'
import { useNachlauf } from '@/hooks/use-nachlauf'
import { useOptimisticMutation } from '@/hooks/use-optimistic-mutation'
import { useOfflineApiQuery } from '@/hooks/use-offline-api-query'
import { queryKeys } from '@/lib/query-keys'
import {
  getCachedChecklisten,
  OUTBOX_SYNCED_EVENT_NAME,
} from '@/lib/offline-sync'
import { cacheChecklisten } from '@/lib/offline-db'
import { UndoToast } from '@/components/undo-toast'
import {
  CHECKLISTE_HUB_ANLAESSE,
  normalizeHubAnlass,
  type ChecklisteHubAnlass,
} from '@/lib/checkliste-hub-anlass'

/** Toast-Zeilenumbruch vermeiden: einheitlich kürzen */
function truncateForUndoToast(s: string, maxLen: number): string {
  const t = s.trim()
  if (t.length <= maxLen) return t
  return `${t.slice(0, maxLen)}…`
}

/** Checkbox wie in der Packliste (Pauschal / normales Abhaken) */
const CHECKLIST_RUNNER_CHECKBOX_CLASS =
  'h-6 w-6 min-h-6 min-w-6 rounded-md border-2 border-gray-300 data-[state=checked]:bg-primary data-[state=checked]:border-primary'

function ChecklisteRunnerEintrag({
  entry,
  checklistId,
  onToggle,
  hideErledigteEinträge,
  onShowUndo,
}: {
  entry: ChecklisteEintrag
  checklistId: string
  onToggle: (checklistId: string, entryId: string, erledigt: boolean) => void
  hideErledigteEinträge: boolean
  onShowUndo?: (message: string, undoAction: () => void) => void
}) {
  const t = useTranslations('checklisten')
  const [bewegung, setBewegung] = useState<ZeilenBewegung>(null)
  const [hasExited, setHasExited] = useState(false)
  const previousShouldHideRef = useRef<boolean | 'init'>('init')

  /** Ausblenden wie in der Packliste: Micro-Animation beim frischen Abhaken, nicht beim Laden schon erledigter Einträge. */
  const shouldHide = hideErledigteEinträge && entry.erledigt
  useEffect(() => {
    if (previousShouldHideRef.current === 'init') {
      previousShouldHideRef.current = shouldHide
      if (shouldHide) setHasExited(true)
      return undefined
    }
    if (shouldHide) {
      const wasVisible = !previousShouldHideRef.current
      previousShouldHideRef.current = true
      if (wasVisible) {
        setBewegung('zu')
        const t = setTimeout(() => setHasExited(true), ZEILE_ZU_MS)
        return () => clearTimeout(t)
      }
      setHasExited(true)
      return undefined
    }
    const warVersteckt = previousShouldHideRef.current
    previousShouldHideRef.current = false
    setHasExited(false)
    setBewegung(warVersteckt ? 'auf' : null)
    if (!warVersteckt) return undefined
    const t = setTimeout(() => setBewegung(null), ZEILE_AUF_MS)
    return () => clearTimeout(t)
  }, [shouldHide])

  const handleChecked = (checked: boolean) => {
    onToggle(checklistId, entry.id, checked)
    if (checked && hideErledigteEinträge && onShowUndo) {
      const textPart = truncateForUndoToast(entry.text, 72)
      onShowUndo(t('doneUndo', { text: textPart }), () => {
        onToggle(checklistId, entry.id, false)
      })
    }
  }

  if (hasExited) {
    return null
  }

  return (
    <EinklappZeile bewegung={bewegung}>
      <ListTile
        className={cn(
          'mb-2 py-2 px-3 overflow-hidden transition-all duration-200',
          bewegung !== 'zu' && (entry.erledigt ? 'opacity-60' : 'hover:shadow-md')
        )}
      >
        <div className="flex items-start space-x-3">
          <div className="mt-0.5 flex-shrink-0">
            <Checkbox
              id={`chk-runner-${entry.id}`}
              checked={entry.erledigt}
              onCheckedChange={v => handleChecked(v === true)}
              className={CHECKLIST_RUNNER_CHECKBOX_CLASS}
            />
          </div>
          <label
            htmlFor={`chk-runner-${entry.id}`}
            className={cn(
              'text-sm font-medium leading-snug cursor-pointer transition-colors flex-1 min-w-0 pt-0.5',
              entry.erledigt ? 'line-through text-muted-foreground' : 'text-foreground'
            )}
          >
            {entry.text}
          </label>
        </div>
      </ListTile>
    </EinklappZeile>
  )
}

const P_CL = 'cl:'
const P_K = 'k:'
const P_E = 'e:'
const P_DROP = 'drop:'

function clId(id: string) {
  return `${P_CL}${id}`
}
function parseClId(s: string) {
  return s.startsWith(P_CL) ? s.slice(P_CL.length) : null
}
function kId(id: string) {
  return `${P_K}${id}`
}
function parseKId(s: string) {
  return s.startsWith(P_K) ? s.slice(P_K.length) : null
}
function eId(id: string) {
  return `${P_E}${id}`
}
function parseEId(s: string) {
  return s.startsWith(P_E) ? s.slice(P_E.length) : null
}
function dropId(kategorieId: string) {
  return `${P_DROP}${kategorieId}`
}
function parseDropId(s: string) {
  return s.startsWith(P_DROP) ? s.slice(P_DROP.length) : null
}

function mapToggleErledigt(
  lists: ChecklisteMitStruktur[],
  checklistId: string,
  entryId: string,
  erledigt: boolean
): ChecklisteMitStruktur[] {
  return lists.map((c) => {
    if (c.id !== checklistId) return c
    return {
      ...c,
      kategorien: c.kategorien.map((k) => ({
        ...k,
        eintraege: k.eintraege.map((e) => (e.id === entryId ? { ...e, erledigt } : e)),
      })),
    }
  })
}

function SortableChecklistCard({
  checklist,
  onOpen,
}: {
  checklist: ChecklisteMitStruktur
  onOpen: () => void
}) {
  const t = useTranslations('checklisten')
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: clId(checklist.id),
  })
  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.55 : 1,
  }
  const total = checklist.kategorien.reduce((n, k) => n + k.eintraege.length, 0)
  const done = checklist.kategorien.reduce(
    (n, k) => n + k.eintraege.filter(e => e.erledigt).length,
    0
  )
  return (
    <div ref={setNodeRef} style={style}>
      <Card
        className="cursor-pointer hover:border-primary/40 transition-colors"
        onClick={() => onOpen()}
      >
        <CardHeader className="flex flex-row items-center gap-2 space-y-0 p-3">
          <button
            type="button"
            {...attributes}
            {...listeners}
            className="flex items-center justify-center min-w-[44px] min-h-[44px] -ml-2 text-muted-foreground cursor-grab active:cursor-grabbing shrink-0"
            style={{ touchAction: 'none' }}
            aria-label={t('sortChecklist')}
            onClick={e => e.stopPropagation()}
          >
            <GripVertical className="h-5 w-5" />
          </button>
          <div className="flex-1 min-w-0 flex flex-col justify-center gap-0.5 py-0.5">
            <CardTitle className="text-base font-semibold text-brand-heading leading-tight">
              {checklist.titel}
            </CardTitle>
            <p className="text-xs text-muted-foreground">
              {t('progress', { done, total })}
              {checklist.hub_anlass && checklist.hub_anlass !== 'keine'
                ? t('hub', { anlass: t(`hubAnlass.${checklist.hub_anlass}`) })
                : ''}
            </p>
          </div>
          <ListChecks className="h-5 w-5 text-muted-foreground shrink-0" />
        </CardHeader>
      </Card>
    </div>
  )
}

function CategoryDropZone({ kategorieId, children }: { kategorieId: string; children: ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id: dropId(kategorieId) })
  return (
    <div
      ref={setNodeRef}
      className={cn('rounded-md min-h-[48px] transition-colors', isOver && 'bg-primary/5')}
    >
      {children}
    </div>
  )
}

function SortableEditorCategoryBlock({
  katId,
  titel,
  onRename,
  onDelete,
  children,
}: {
  katId: string
  titel: string
  onRename: () => void
  onDelete: () => void
  children: ReactNode
}) {
  const t = useTranslations('checklisten')
  const tCommon = useTranslations('common')
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: kId(katId),
  })
  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.55 : 1,
  }
  const [menuOpen, setMenuOpen] = useState(false)
  return (
    <div ref={setNodeRef} style={style} className="rounded-lg border bg-card overflow-hidden">
      <div className="flex items-center gap-2 p-3 border-b bg-muted/50">
        <button
          type="button"
          {...attributes}
          {...listeners}
          className="flex items-center justify-center min-w-[44px] min-h-[44px] -ml-2 text-muted-foreground cursor-grab active:cursor-grabbing shrink-0"
          style={{ touchAction: 'none' }}
          aria-label={t('sortKategorie')}
        >
          <GripVertical className="h-5 w-5" />
        </button>
        <p className="font-semibold text-brand-heading flex-1 min-w-0 truncate">{titel}</p>
        <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
          <DropdownMenuTrigger asChild>
            <Button aria-label={tCommon('moreActions')} variant="ghost" size="icon" className="h-8 w-8 shrink-0">
              <MoreVertical className="h-4 w-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem
              onSelect={() => {
                setMenuOpen(false)
                onRename()
              }}
            >
              <Pencil className="h-4 w-4 mr-2" />
              {t('umbenennen')}
            </DropdownMenuItem>
            <DropdownMenuItem
              onSelect={() => {
                setMenuOpen(false)
                onDelete()
              }}
              className="text-destructive focus:text-destructive"
            >
              <Trash2 className="h-4 w-4 mr-2" />
              {tCommon('delete')}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      {children}
    </div>
  )
}

function SortableEntryRow({
  entry,
  onEdit,
  onDelete,
}: {
  entry: ChecklisteEintrag
  onEdit: () => void
  onDelete: () => void
}) {
  const t = useTranslations('checklisten')
  const tCommon = useTranslations('common')
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: eId(entry.id),
  })
  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.55 : 1,
  }
  const [menuOpen, setMenuOpen] = useState(false)
  return (
    <div
      ref={setNodeRef}
      style={style}
      className="flex items-center gap-2 py-2 px-3 border-b border-border/50 last:border-0 hover:bg-muted/40"
    >
      <button
        type="button"
        {...attributes}
        {...listeners}
        className="flex items-center justify-center min-w-[40px] min-h-[40px] -my-1 text-muted-foreground cursor-grab active:cursor-grabbing shrink-0"
        style={{ touchAction: 'none' }}
        aria-label={t('sortEintrag')}
      >
        <GripVertical className="h-4 w-4" />
      </button>
      <p className="text-sm flex-1 min-w-0">{entry.text}</p>
      <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
        <DropdownMenuTrigger asChild>
          <Button aria-label={tCommon('moreActions')} variant="ghost" size="icon" className="h-8 w-8 shrink-0">
            <MoreVertical className="h-4 w-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem
            onSelect={() => {
              setMenuOpen(false)
              onEdit()
            }}
          >
            <Pencil className="h-4 w-4 mr-2" />
            {tCommon('edit')}
          </DropdownMenuItem>
          <DropdownMenuItem
            onSelect={() => {
              setMenuOpen(false)
              onDelete()
            }}
            className="text-destructive focus:text-destructive"
          >
            <Trash2 className="h-4 w-4 mr-2" />
            {tCommon('delete')}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}

function buildEntryReorderPayload(c: ChecklisteMitStruktur): {
  id: string
  kategorie_id: string
  reihenfolge: number
}[] {
  const updates: { id: string; kategorie_id: string; reihenfolge: number }[] = []
  for (const kat of c.kategorien) {
    kat.eintraege.forEach((e, i) => {
      updates.push({ id: e.id, kategorie_id: kat.id, reihenfolge: i })
    })
  }
  return updates
}

export type ChecklistenHeaderContext = {
  subtitle: string | null
  progress: { done: number; total: number } | null
}

export interface ChecklistenToolProps {
  /** Steuert Sticky-Header (Untertitel + Fortschritt) auf der Checklisten-Seite */
  onHeaderContextChange?: (ctx: ChecklistenHeaderContext) => void
  /** Ziel für Drei-Punkte-Menü rechts im Sticky-Header (Detailansicht) */
  headerTrailingRef?: RefObject<HTMLDivElement | null>
}

const CHECKLISTEN_PATH = '/tools/checklisten'

export function ChecklistenTool({ onHeaderContextChange, headerTrailingRef }: ChecklistenToolProps) {
  const router = useRouter()
  const searchParams = useSearchParams()
  const detailId = searchParams.get('id')?.trim() || null

  const t = useTranslations('checklisten')
  const tc = useTranslations('common')
  const tCommon = useTranslations('common')
  const tPrint = useTranslations('print')
  const { canAccessConfig } = useAuth()
  const { toast } = useToast()
  const { mutate } = useOptimisticMutation()
  const checklistenQuery = useOfflineApiQuery<ChecklisteMitStruktur[]>({
    queryKey: queryKeys.checklisten.tree,
    url: '/api/checklisten',
    init: { cache: 'no-store' },
    cacheWrite: cacheChecklisten,
    cacheRead: async () => {
      const cached = await getCachedChecklisten()
      if (cached.length > 0) {
        toast({
          title:
            typeof navigator !== 'undefined' && !navigator.onLine
              ? t('offlineMode')
              : t('limitedConnection'),
          description: t('cached'),
        })
      }
      return cached
    },
    empty: [],
  })
  const data = checklistenQuery.data
  const setData = checklistenQuery.setData
  const loading = checklistenQuery.isPending
  const loadFailed = checklistenQuery.isError
  const [editMode, setEditMode] = useState(false)
  const [newListOpen, setNewListOpen] = useState(false)
  const [newListTitel, setNewListTitel] = useState('')
  const [newListAnlass, setNewListAnlass] = useState<ChecklisteHubAnlass>('keine')
  const [deleteListId, setDeleteListId] = useState<string | null>(null)
  const [resetListId, setResetListId] = useState<string | null>(null)
  const [deleteKat, setDeleteKat] = useState<{ checklistId: string; katId: string; titel: string } | null>(
    null
  )
  const [entryModal, setEntryModal] = useState<{
    checklistId: string
    kategorieId: string
    entry: ChecklisteEintrag | null
  } | null>(null)
  const [entryText, setEntryText] = useState('')
  const [katModal, setKatModal] = useState<{
    checklistId: string
    katId: string | null
    titel: string
  } | null>(null)
  const [katTitel, setKatTitel] = useState('')
  /** Runner: abgehakte Einträge ausblenden (Standard an – wie Packliste). */
  const [hideErledigteEinträge, setHideErledigteEinträge] = useState(true)
  const [undoToast, setUndoToast] = useState<{
    visible: boolean
    message: string
    action: () => void
  } | null>(null)

  const sensors = useSensors(
    useSensor(TouchSensor, { activationConstraint: { delay: 160, tolerance: 8 } }),
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  )

  useEffect(() => {
    if (loadFailed) toast({ title: t('loadFailed'), variant: 'destructive' })
  }, [loadFailed, toast, t])

  const refetchChecklisten = checklistenQuery.refetch
  const load = useCallback(async () => {
    await refetchChecklisten()
  }, [refetchChecklisten])

  useEffect(() => {
    if (typeof window === 'undefined') return
    const onSynced = () => {
      void load()
    }
    window.addEventListener(OUTBOX_SYNCED_EVENT_NAME, onSynced)
    return () => window.removeEventListener(OUTBOX_SYNCED_EVENT_NAME, onSynced)
  }, [load])

  useEffect(() => {
    if (!detailId) setEditMode(false)
  }, [detailId])

  useEffect(() => {
    setHideErledigteEinträge(true)
    setUndoToast(null)
  }, [detailId])

  const showChecklistUndo = useCallback((message: string, undoAction: () => void) => {
    setUndoToast({
      visible: true,
      message,
      action: undoAction,
    })
  }, [])

  const openChecklist = useCallback((id: string) => {
    router.push(`${CHECKLISTEN_PATH}?id=${encodeURIComponent(id)}`, { scroll: false })
  }, [router])

  const goToChecklistenOverview = useCallback(() => {
    router.replace(CHECKLISTEN_PATH, { scroll: false })
    setEditMode(false)
  }, [router])

  useEffect(() => {
    if (loading) return
    if (detailId && !data.some(c => c.id === detailId)) {
      router.replace(CHECKLISTEN_PATH, { scroll: false })
    }
  }, [loading, detailId, data, router])

  const activeChecklist = useMemo(
    () => (detailId ? data.find(c => c.id === detailId) : null),
    [data, detailId]
  )

  const abhakStand = useMemo(() => {
    const offen = new Set<string>()
    const erledigt = new Set<string>()
    for (const k of activeChecklist?.kategorien ?? []) {
      for (const e of k.eintraege) (e.erledigt ? erledigt : offen).add(e.id)
    }
    return { offen, erledigt }
  }, [activeChecklist])
  /** Hält Überschrift und Liste, bis der letzte abgehakte Eintrag zusammengeklappt ist */
  const nochEinklappend = useNachlauf(
    abhakStand.offen,
    abhakStand.erledigt,
    `${detailId}|${hideErledigteEinträge}|${editMode}`,
    ZEILE_ZU_MS
  )

  useEffect(() => {
    if (!onHeaderContextChange) return
    if (!detailId) {
      onHeaderContextChange({ subtitle: null, progress: null })
      return
    }
    const c = data.find(x => x.id === detailId)
    if (!c) {
      onHeaderContextChange({ subtitle: null, progress: null })
      return
    }
    const total = c.kategorien.reduce((n, k) => n + k.eintraege.length, 0)
    const done = c.kategorien.reduce(
      (n, k) => n + k.eintraege.filter(e => e.erledigt).length,
      0
    )
    onHeaderContextChange({
      subtitle: c.titel,
      progress: total > 0 ? { done, total } : null,
    })
  }, [detailId, data, onHeaderContextChange])

  const sortedLists = useMemo(
    () => [...data].sort((a, b) => a.reihenfolge - b.reihenfolge || a.titel.localeCompare(b.titel)),
    [data]
  )

  const allEditorSortableIds = useMemo(() => {
    if (!activeChecklist || !editMode) return []
    const ids: string[] = []
    for (const k of activeChecklist.kategorien) {
      ids.push(kId(k.id))
      for (const e of k.eintraege) ids.push(eId(e.id))
    }
    return ids
  }, [activeChecklist, editMode])

  const persistEntryOrder = async (c: ChecklisteMitStruktur) => {
    const updates = buildEntryReorderPayload(c)
    const res = await fetch(`/api/checklisten/${c.id}/eintraege/reorder`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ updates }),
    })
    const j = (await res.json()) as { success?: boolean; error?: string }
    if (!res.ok || !j.success) {
      toast({
        title: apiFehlertext(j) || t('sortSaveFailed'),
        variant: 'destructive',
      })
      await load()
      return
    }
    await load()
  }

  const handleDragEndOverview = async (event: DragEndEvent) => {
    const { active, over } = event
    if (!over || active.id === over.id) return
    const a = parseClId(String(active.id))
    const o = parseClId(String(over.id))
    if (!a || !o) return
    const oldIndex = sortedLists.findIndex(c => c.id === a)
    const newIndex = sortedLists.findIndex(c => c.id === o)
    if (oldIndex < 0 || newIndex < 0) return
    const reordered = arrayMove([...sortedLists], oldIndex, newIndex)
    const orderedIds = reordered.map(c => c.id)
    const res = await fetch('/api/checklisten', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ orderedIds }),
    })
    const j = (await res.json()) as { success?: boolean; error?: string }
    if (!res.ok || !j.success) {
      toast({
        title: apiFehlertext(j) || t('orderSaveFailed'),
        variant: 'destructive',
      })
    }
    await load()
  }

  const handleDragEndEditor = async (event: DragEndEvent) => {
    if (!activeChecklist || !canAccessConfig) return
    const { active, over } = event
    if (!over) return

    const activeStr = String(active.id)
    const overStr = String(over.id)

    // Kategorie-Reihenfolge
    const ak = parseKId(activeStr)
    if (ak) {
      const ok = parseKId(overStr)
      if (!ok) return
      const cats = [...activeChecklist.kategorien].sort(
        (a, b) => a.reihenfolge - b.reihenfolge || a.titel.localeCompare(b.titel)
      )
      const oldIndex = cats.findIndex(k => k.id === ak)
      const newIndex = cats.findIndex(k => k.id === ok)
      if (oldIndex < 0 || newIndex < 0 || oldIndex === newIndex) return
      const reordered = arrayMove(cats, oldIndex, newIndex)
      const orderedIds = reordered.map(k => k.id)
      const res = await fetch(`/api/checklisten/${activeChecklist.id}/kategorien/reorder`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ orderedIds }),
      })
      const j = (await res.json()) as { success?: boolean; error?: string }
      if (!res.ok || !j.success)
        toast({ title: apiFehlertext(j) || t('error'), variant: 'destructive' })
      await load()
      return
    }

    // Eintrag
    const entryId = parseEId(activeStr)
    if (!entryId) return

    const findCatOfEntry = (eid: string) =>
      activeChecklist.kategorien.find(k => k.eintraege.some(e => e.id === eid))

    const fromKat = findCatOfEntry(entryId)
    if (!fromKat) return

    const entry = fromKat.eintraege.find(e => e.id === entryId)
    if (!entry) return

    const dropK = parseDropId(overStr)
    const overEntryId = parseEId(overStr)
    const overKatId = parseKId(overStr)

    let toKatId: string | null = null
    if (dropK) toKatId = dropK
    else if (overEntryId) {
      const ok = findCatOfEntry(overEntryId)
      if (ok) toKatId = ok.id
    } else if (overKatId) toKatId = overKatId

    if (!toKatId) return

    const next: ChecklisteMitStruktur = {
      ...activeChecklist,
      kategorien: activeChecklist.kategorien.map(k => ({
        ...k,
        eintraege: [...k.eintraege],
      })),
    }

    if (fromKat.id === toKatId) {
      const bucket = next.kategorien.find(k => k.id === toKatId)
      if (!bucket) return
      const list = [...bucket.eintraege]
      const oldIdx = list.findIndex(e => e.id === entryId)
      if (oldIdx < 0) return

      if (dropK === toKatId) {
        bucket.eintraege = arrayMove(list, oldIdx, list.length - 1)
      } else if (overEntryId && overEntryId !== entryId) {
        const newIdx = list.findIndex(e => e.id === overEntryId)
        if (newIdx < 0) return
        bucket.eintraege = arrayMove(list, oldIdx, newIdx)
      } else {
        return
      }
    } else {
      for (const k of next.kategorien) {
        k.eintraege = k.eintraege.filter(e => e.id !== entryId)
      }
      const target = next.kategorien.find(k => k.id === toKatId)
      if (!target) return
      const moved: ChecklisteEintrag = { ...entry, kategorie_id: toKatId }
      let insertIndex = target.eintraege.length
      if (overEntryId) {
        const i = target.eintraege.findIndex(e => e.id === overEntryId)
        if (i >= 0) insertIndex = i
      }
      target.eintraege.splice(insertIndex, 0, moved)
    }

    await persistEntryOrder(next)
  }

  const toggleErledigt = useCallback(
    async (checklistId: string, entryId: string, erledigt: boolean) => {
      setData((prev) => mapToggleErledigt(prev, checklistId, entryId, erledigt))
      const r = await mutate({
        table: 'checklisten-eintrag-erledigt',
        action: 'patch',
        key: `${checklistId}|${entryId}`,
        payload: { erledigt },
        context: { checklistId, eintragId: entryId },
      })
      if (!r.ok && !r.queued) {
        await load()
        toast({ title: r.error ?? tCommon('saveFailed'), variant: 'destructive' })
        return
      }
      setData((prev) => {
        void cacheChecklisten(prev).catch(() => {})
        return prev
      })
    },
    [mutate, load, setData, toast, tCommon]
  )

  const createList = async () => {
    const titel = newListTitel.trim()
    if (!titel) return
    const res = await fetch('/api/checklisten', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ titel, hub_anlass: newListAnlass }),
    })
    const j = (await res.json()) as { success?: boolean; id?: string; error?: string }
    if (!res.ok || !j.success) {
      toast({ title: apiFehlertext(j) || tc('createFailed'), variant: 'destructive' })
      return
    }
    setNewListOpen(false)
    setNewListTitel('')
    setNewListAnlass('keine')
    toast({ title: t('created') })
    await load()
  }

  const saveHubAnlass = async (checklistId: string, hubAnlass: ChecklisteHubAnlass) => {
    const res = await fetch(`/api/checklisten/${checklistId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ hub_anlass: hubAnlass }),
    })
    const j = (await res.json()) as { success?: boolean; error?: string }
    if (!res.ok || !j.success) {
      toast({ title: apiFehlertext(j) || tCommon('saveFailed'), variant: 'destructive' })
      return
    }
    setData((prev) =>
      prev.map((c) => (c.id === checklistId ? { ...c, hub_anlass: hubAnlass } : c))
    )
  }

  const confirmDeleteList = async () => {
    if (!deleteListId) return
    const res = await fetch(`/api/checklisten/${deleteListId}`, { method: 'DELETE' })
    const j = (await res.json()) as { success?: boolean; error?: string }
    if (!res.ok || !j.success) {
      toast({ title: apiFehlertext(j) || tCommon('deleteFailed'), variant: 'destructive' })
      return
    }
    if (detailId === deleteListId) {
      router.replace(CHECKLISTEN_PATH, { scroll: false })
      setEditMode(false)
    }
    setDeleteListId(null)
    toast({ title: t('deletedList') })
    await load()
  }

  const confirmReset = async () => {
    if (!resetListId) return
    const res = await fetch(`/api/checklisten/${resetListId}/reset`, { method: 'POST' })
    const j = (await res.json()) as { success?: boolean; error?: string }
    if (!res.ok || !j.success) {
      toast({ title: apiFehlertext(j) || t('resetFailed'), variant: 'destructive' })
      return
    }
    setResetListId(null)
    toast({ title: t('resetDone') })
    await load()
  }

  const saveEntry = async () => {
    if (!entryModal) return
    const text = entryText.trim()
    if (!text) {
      toast({ title: t('textRequired'), variant: 'destructive' })
      return
    }
    if (entryModal.entry) {
      const res = await fetch(
        `/api/checklisten/${entryModal.checklistId}/eintraege/${entryModal.entry.id}`,
        {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text }),
        }
      )
      const j = (await res.json()) as { success?: boolean; error?: string }
      if (!res.ok || !j.success) {
        toast({ title: apiFehlertext(j) || tCommon('saveFailed'), variant: 'destructive' })
        return
      }
    } else {
      const res = await fetch(`/api/checklisten/${entryModal.checklistId}/eintraege`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kategorieId: entryModal.kategorieId, text }),
      })
      const j = (await res.json()) as { success?: boolean; error?: string }
      if (!res.ok || !j.success) {
        toast({ title: apiFehlertext(j) || tc('createFailed'), variant: 'destructive' })
        return
      }
    }
    setEntryModal(null)
    setEntryText('')
    await load()
  }

  const saveKategorie = async () => {
    if (!katModal) return
    const titel = katTitel.trim()
    if (!titel) {
      toast({ title: t('titleRequired'), variant: 'destructive' })
      return
    }
    if (katModal.katId) {
      const res = await fetch(
        `/api/checklisten/${katModal.checklistId}/kategorien/${katModal.katId}`,
        {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ titel }),
        }
      )
      const j = (await res.json()) as { success?: boolean; error?: string }
      if (!res.ok || !j.success) {
        toast({ title: apiFehlertext(j) || tCommon('saveFailed'), variant: 'destructive' })
        return
      }
    } else {
      const res = await fetch(`/api/checklisten/${katModal.checklistId}/kategorien`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ titel }),
      })
      const j = (await res.json()) as { success?: boolean; error?: string }
      if (!res.ok || !j.success) {
        toast({ title: apiFehlertext(j) || tc('createFailed'), variant: 'destructive' })
        return
      }
    }
    setKatModal(null)
    setKatTitel('')
    await load()
  }

  const deleteKategorieConfirmed = async () => {
    if (!deleteKat) return
    const res = await fetch(
      `/api/checklisten/${deleteKat.checklistId}/kategorien/${deleteKat.katId}`,
      { method: 'DELETE' }
    )
    const j = (await res.json()) as { success?: boolean; error?: string }
    if (!res.ok || !j.success) {
      toast({ title: apiFehlertext(j) || tCommon('deleteFailed'), variant: 'destructive' })
      return
    }
    setDeleteKat(null)
    toast({ title: t('deletedKategorie') })
    await load()
  }

  const overviewIds = useMemo(() => sortedLists.map(c => clId(c.id)), [sortedLists])

  if (loading && data.length === 0) {
    return <ChecklistenSkeleton label={t('loading')} liste={!!detailId} />
  }

  // Detail-Ansicht
  if (detailId && activeChecklist) {
    const catsSorted = [...activeChecklist.kategorien].sort(
      (a, b) => a.reihenfolge - b.reihenfolge || a.titel.localeCompare(b.titel)
    )
    const runnerTotal = catsSorted.reduce((n, k) => n + k.eintraege.length, 0)
    const runnerDone = catsSorted.reduce(
      (n, k) => n + k.eintraege.filter(e => e.erledigt).length,
      0
    )
    const allRunnerErledigt = runnerTotal > 0 && runnerDone === runnerTotal

    const headerTrailingEl = headerTrailingRef?.current ?? null
    const detailActionsMenu =
      headerTrailingEl && !editMode ? (
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-9 w-9 shrink-0 rounded-full border-0 bg-transparent text-foreground shadow-none hover:bg-neutral-100 focus-visible:ring-2 focus-visible:ring-primary/30"
              aria-label={tCommon('moreActions')}
            >
              <MoreVertical className="h-5 w-5" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="z-40 min-w-[10rem]">
            <DropdownMenuItem
              className="cursor-pointer gap-2"
              onSelect={() => setHideErledigteEinträge(v => !v)}
            >
              {hideErledigteEinträge ? (
                <>
                  <Eye className="h-4 w-4 shrink-0" />
                  {t('showDone')}
                </>
              ) : (
                <>
                  <EyeOff className="h-4 w-4 shrink-0" />
                  {t('hideDone')}
                </>
              )}
            </DropdownMenuItem>
            <DropdownMenuItem className="cursor-pointer gap-2" asChild>
              <Link href={`/tools/checklisten/druck?id=${encodeURIComponent(detailId)}`}>
                <Printer className="h-4 w-4 shrink-0" aria-hidden />
                {tPrint('print')}
              </Link>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem className="cursor-pointer gap-2" onSelect={() => setResetListId(detailId)}>
              <RotateCcw className="h-4 w-4" />
              {t('reset')}
            </DropdownMenuItem>
            {canAccessConfig ? (
              <>
                <DropdownMenuItem className="cursor-pointer gap-2" onSelect={() => setEditMode(true)}>
                  <Pencil className="h-4 w-4" />
                  {tCommon('edit')}
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  className="cursor-pointer gap-2 text-destructive focus:text-destructive"
                  onSelect={() => setDeleteListId(detailId)}
                >
                  <Trash2 className="h-4 w-4" />
                  {tCommon('delete')}
                </DropdownMenuItem>
              </>
            ) : null}
          </DropdownMenuContent>
        </DropdownMenu>
      ) : null

    return (
      <div className="space-y-4">
        {headerTrailingEl && detailActionsMenu ? createPortal(detailActionsMenu, headerTrailingEl) : null}

        {editMode && canAccessConfig ? (
          <>
            <div className="-mx-4 sm:-mx-6 px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={goToChecklistenOverview}
                className="bg-card hover:bg-neutral-50"
              >
                <ArrowLeft className="h-4 w-4 mr-1 shrink-0" />
                {t('toOverview')}
              </Button>
              <div className="flex flex-wrap items-center gap-2">
                <Button variant="secondary" size="sm" onClick={() => setEditMode(false)}>
                  {tCommon('done')}
                </Button>
                <Button variant="destructive" size="sm" onClick={() => setDeleteListId(detailId)}>
                  {t('deleteList')}
                </Button>
              </div>
            </div>
            <div className="space-y-1.5">
              <Label>{t('hubLabel')}</Label>
              <Select
                value={normalizeHubAnlass(activeChecklist.hub_anlass)}
                onValueChange={(v) => {
                  void saveHubAnlass(detailId, normalizeHubAnlass(v))
                }}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {CHECKLISTE_HUB_ANLAESSE.map((anlass) => (
                    <SelectItem key={anlass} value={anlass}>
                      {t(`hubAnlass.${anlass}`)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <DndContext
              accessibility={DND_ACCESSIBILITY_DE}
              sensors={sensors}
              collisionDetection={closestCenter}
              onDragEnd={handleDragEndEditor}
            >
              <SortableContext items={allEditorSortableIds} strategy={verticalListSortingStrategy}>
                <div className="space-y-4">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setKatModal({ checklistId: detailId, katId: null, titel: '' })
                      setKatTitel('')
                    }}
                  >
                    <Plus className="h-4 w-4 mr-1" />
                    {t('addKategorie')}
                  </Button>
                  {catsSorted.map(kat => (
                    <SortableEditorCategoryBlock
                      key={kat.id}
                      katId={kat.id}
                      titel={kat.titel}
                      onRename={() => {
                        setKatModal({ checklistId: detailId, katId: kat.id, titel: kat.titel })
                        setKatTitel(kat.titel)
                      }}
                      onDelete={() =>
                        setDeleteKat({
                          checklistId: detailId,
                          katId: kat.id,
                          titel: kat.titel,
                        })
                      }
                    >
                      <CategoryDropZone kategorieId={kat.id}>
                        {kat.eintraege.map(e => (
                          <SortableEntryRow
                            key={e.id}
                            entry={e}
                            onEdit={() => {
                              setEntryModal({
                                checklistId: detailId,
                                kategorieId: kat.id,
                                entry: e,
                              })
                              setEntryText(e.text)
                            }}
                            onDelete={async () => {
                              const res = await fetch(
                                `/api/checklisten/${detailId}/eintraege/${e.id}`,
                                { method: 'DELETE' }
                              )
                              const j = (await res.json()) as { success?: boolean; error?: string }
                              if (!res.ok || !j.success)
                                toast({
                                  title: apiFehlertext(j) || tCommon('deleteFailed'),
                                  variant: 'destructive',
                                })
                              else await load()
                            }}
                          />
                        ))}
                        <div className="px-3 pt-4 pb-2">
                          <Button
                            variant="ghost"
                            size="sm"
                            className="text-brand-heading"
                            onClick={() => {
                              setEntryModal({
                                checklistId: detailId,
                                kategorieId: kat.id,
                                entry: null,
                              })
                              setEntryText('')
                            }}
                          >
                            <Plus className="h-4 w-4 mr-1" />
                            {t('addEintrag')}
                          </Button>
                        </div>
                      </CategoryDropZone>
                    </SortableEditorCategoryBlock>
                  ))}
                </div>
              </SortableContext>
            </DndContext>
          </>
        ) : (
          <div className="-mx-4 sm:-mx-6 px-4 sm:px-6 py-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={goToChecklistenOverview}
                className="bg-card hover:bg-neutral-50"
              >
                <ArrowLeft className="h-4 w-4 mr-1 shrink-0" />
                {t('toOverview')}
              </Button>
            </div>
            <div className="space-y-6">
              {allRunnerErledigt && hideErledigteEinträge && nochEinklappend.size === 0 ? (
                <BrandEmptyState
                  className="min-h-[50vh]"
                  illustration={
                    <SuccessEmptyIllustration className={EMPTY_ILLUSTRATION_CLASS} />
                  }
                  title={t('allDoneTitle')}
                  description={t('allDoneDescription')}
                />
              ) : (
                catsSorted.map(kat => {
                  if (hideErledigteEinträge && !kat.eintraege.some(e => !e.erledigt || nochEinklappend.has(e.id))) {
                    return null
                  }
                  return (
                    <div key={kat.id}>
                      <h3 className="text-xs font-bold text-muted-foreground uppercase tracking-wider mb-3 px-1">
                        {kat.titel}
                      </h3>
                      <Card className="border-none shadow-none overflow-hidden bg-transparent">
                        <CardContent className="p-0 bg-transparent">
                          {kat.eintraege.map(e => (
                            <ChecklisteRunnerEintrag
                              key={e.id}
                              entry={e}
                              checklistId={detailId}
                              onToggle={toggleErledigt}
                              hideErledigteEinträge={hideErledigteEinträge}
                              onShowUndo={showChecklistUndo}
                            />
                          ))}
                        </CardContent>
                      </Card>
                    </div>
                  )
                })
              )}
            </div>
          </div>
        )}

        {undoToast ? (
          <UndoToast
            isVisible={undoToast.visible}
            message={undoToast.message}
            onUndo={undoToast.action}
            onDismiss={() => setUndoToast(null)}
          />
        ) : null}

        <ConfirmDialog
          open={resetListId !== null}
          onOpenChange={o => !o && setResetListId(null)}
          title={t('confirmReset.title')}
          description={t('confirmReset.description')}
          confirmLabel={t('reset')}
          variant="default"
          onConfirm={confirmReset}
        />
        <ConfirmDialog
          open={deleteListId !== null}
          onOpenChange={o => !o && setDeleteListId(null)}
          title={t('confirmDeleteList.title')}
          description={t('confirmDeleteList.description')}
          confirmLabel={tCommon('delete')}
          variant="destructive"
          onConfirm={confirmDeleteList}
        />
        <ConfirmDialog
          open={deleteKat !== null}
          onOpenChange={o => !o && setDeleteKat(null)}
          title={t('confirmDeleteKategorie.title')}
          description={t('confirmDeleteKategorie.description', { titel: deleteKat?.titel ?? '' })}
          confirmLabel={tCommon('delete')}
          variant="destructive"
          onConfirm={deleteKategorieConfirmed}
        />
        <ResponsiveModal
          open={entryModal !== null}
          onOpenChange={o => {
            if (!o) {
              setEntryModal(null)
              setEntryText('')
            }
          }}
          title={entryModal?.entry ? t('entryEdit') : t('entryNew')}
        >
          <div className="space-y-3 pt-2">
            <Label htmlFor="entry-text">{t('entryText')}</Label>
            <Input
              id="entry-text"
              value={entryText}
              onChange={e => setEntryText(e.target.value)}
              placeholder={t('entryPlaceholder')}
            />
            <Button onClick={saveEntry}>{tCommon('save')}</Button>
          </div>
        </ResponsiveModal>
        <ResponsiveModal
          open={katModal !== null}
          onOpenChange={o => {
            if (!o) {
              setKatModal(null)
              setKatTitel('')
            }
          }}
          title={katModal?.katId ? t('katRename') : t('katNew')}
        >
          <div className="space-y-3 pt-2">
            <Label htmlFor="kat-titel">{t('katTitel')}</Label>
            <Input
              id="kat-titel"
              value={katTitel}
              onChange={e => setKatTitel(e.target.value)}
              placeholder={t('katPlaceholder')}
            />
            <Button onClick={saveKategorie}>{tCommon('save')}</Button>
          </div>
        </ResponsiveModal>
      </div>
    )
  }

  // Übersicht
  return (
    <div className="space-y-4 pt-4 md:pt-6">
      {canAccessConfig ? (
        <DndContext
          accessibility={DND_ACCESSIBILITY_DE}
          sensors={sensors}
          collisionDetection={closestCenter}
          onDragEnd={handleDragEndOverview}
        >
          <SortableContext items={overviewIds} strategy={verticalListSortingStrategy}>
            <div className="grid gap-3 sm:grid-cols-2">
              {sortedLists.map(c => (
                <SortableChecklistCard
                  key={c.id}
                  checklist={c}
                  onOpen={() => openChecklist(c.id)}
                />
              ))}
            </div>
          </SortableContext>
        </DndContext>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {sortedLists.map(c => (
            <div key={c.id}>
              <Card
                className="cursor-pointer hover:border-primary/40 transition-colors"
                onClick={() => openChecklist(c.id)}
              >
                <CardHeader className="flex flex-row items-center gap-2 space-y-0 p-3">
                  <div className="flex-1 min-w-0 flex flex-col justify-center gap-0.5 py-0.5">
                    <CardTitle className="text-base font-semibold text-brand-heading leading-tight">
                      {c.titel}
                    </CardTitle>
                    <p className="text-xs text-muted-foreground">
                      {t('progress', {
                        done: c.kategorien.reduce((n, k) => n + k.eintraege.filter(e => e.erledigt).length, 0),
                        total: c.kategorien.reduce((n, k) => n + k.eintraege.length, 0),
                      })}
                      {c.hub_anlass && c.hub_anlass !== 'keine'
                        ? t('hub', { anlass: t(`hubAnlass.${c.hub_anlass}`) })
                        : ''}
                    </p>
                  </div>
                  <ListChecks className="h-5 w-5 text-muted-foreground shrink-0" />
                </CardHeader>
              </Card>
            </div>
          ))}
        </div>
      )}

      {sortedLists.length === 0 && (
        <BrandEmptyState
          className="min-h-[40vh]"
          illustration={
            <ChecklistEmptyIllustration className={EMPTY_ILLUSTRATION_CLASS} />
          }
          title={t('emptyTitle')}
          description={t('emptyDescription')}
        />
      )}

      <ResponsiveModal open={newListOpen} onOpenChange={setNewListOpen} title={t('newList')}>
        <div className="space-y-3 pt-2">
          <Label htmlFor="new-chk-titel">{t('newListTitel')}</Label>
          <Input
            id="new-chk-titel"
            value={newListTitel}
            onChange={e => setNewListTitel(e.target.value)}
            placeholder={t('newListPlaceholder')}
          />
          <div className="space-y-1.5">
            <Label>{t('hubLabel')}</Label>
            <Select
              value={newListAnlass}
              onValueChange={(v) => setNewListAnlass(normalizeHubAnlass(v))}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {CHECKLISTE_HUB_ANLAESSE.map((anlass) => (
                  <SelectItem key={anlass} value={anlass}>
                    {t(`hubAnlass.${anlass}`)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <Button onClick={createList}>{tCommon('create')}</Button>
        </div>
      </ResponsiveModal>

      {canAccessConfig && (
        <BrandFab
          onClick={() => setNewListOpen(true)}
          aria-label={t('newList')}
        />
      )}
    </div>
  )
}
