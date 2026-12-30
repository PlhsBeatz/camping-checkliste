'use client'

import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type RefObject,
} from 'react'
import { createPortal } from 'react-dom'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import type {
  Optimierung,
  OptimierungPrioritaet,
  OptimierungStatus,
} from '@/lib/db/types'
import { useToast } from '@/hooks/use-toast'
import { useEinklappListe } from '@/hooks/use-einklapp-liste'
import { useOptimisticMutation } from '@/hooks/use-optimistic-mutation'
import { useOfflineApiQuery } from '@/hooks/use-offline-api-query'
import { useVacationsQuery } from '@/hooks/use-stammdaten-queries'
import { queryKeys } from '@/lib/query-keys'
import {
  getCachedOptimierungen,
} from '@/lib/offline-sync'
import {
  cacheOptimierungen,
  removeCachedOptimierung,
} from '@/lib/offline-db'
import { isOffline, showOfflineToast, showQueuedToast } from '@/lib/offline-toast'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { BrandEmptyState } from '@/components/brand-empty-state'
import { EinklappZeile } from '@/components/einklapp-zeile'
import { ListTile } from '@/components/list-tile'
import { BrandFab } from '@/components/brand-fab'
import {
  EMPTY_ILLUSTRATION_CLASS,
  IdeaEmptyIllustration,
  SearchEmptyIllustration,
} from '@/components/brand-empty-illustrations'
import { UndoToast } from '@/components/undo-toast'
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
  Eye,
  EyeOff,
  ExternalLink,
  Globe2,
  MoreVertical,
  Pencil,
  Trash2,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import {
  OptimierungEditDialog,
  type OptimierungCreatePrefill,
} from '@/components/optimierung-edit-dialog'
import {
  formatLinkMenuLabel,
  openExternalUrl,
  OPT_CHECKBOX_CLASS,
  PrioritaetIcon,
  STATUS_LIST_ORDER,
  truncateForUndoToast,
  useFaelligkeitTexte,
} from '@/components/optimierung-shared'
import { ListSkeleton } from '@/components/list-skeleton'

export type OptimierungenToolProps = {
  headerTrailingRef?: RefObject<HTMLDivElement | null>
  canWrite?: boolean
  /** Einmaliges Öffnen des Anlegen-Dialogs (z. B. Share Target) */
  createPrefill?: OptimierungCreatePrefill | null
  onCreatePrefillConsumed?: () => void
}

type Zeile = { status: OptimierungStatus; item: Optimierung }
const zeilenKey = (z: Zeile) => `${z.status}|${z.item.id}`

export function OptimierungenTool({
  headerTrailingRef,
  canWrite = true,
  createPrefill = null,
  onCreatePrefillConsumed,
}: OptimierungenToolProps) {
  const t = useTranslations('optimierungen')
  const tList = useTranslations('optimierungen.list')
  const tToast = useTranslations('optimierungen.toast')
  const tc = useTranslations('common')
  const tConfirm = useTranslations('optimierungen.confirm')
  const tCommon = useTranslations('common')
  const { listLine: faelligkeitListLine } = useFaelligkeitTexte()
  const { toast } = useToast()
  const { mutate } = useOptimisticMutation()
  const {
    data: items,
    setData: setItems,
    isPending: loading,
    isError: loadFailed,
    refetch: refetchItems,
  } = useOfflineApiQuery<Optimierung[]>({
    queryKey: queryKeys.optimierungen.list,
    url: '/api/optimierungen',
    init: { cache: 'no-store' },
    cacheWrite: cacheOptimierungen,
    cacheRead: async () => {
      const cached = await getCachedOptimierungen()
      if (cached.length > 0) {
        showOfflineToast({ description: t('cachedList') })
      }
      return cached
    },
    empty: [],
  })
  const { data: vacations } = useVacationsQuery()

  const [filterPrio, setFilterPrio] = useState<OptimierungPrioritaet | 'alle' | 'ohne'>('alle')
  const [nurOffene, setNurOffene] = useState(true)

  const [editOpen, setEditOpen] = useState(false)
  const [editing, setEditing] = useState<Optimierung | null>(null)
  const [isCreate, setIsCreate] = useState(false)
  const [activeCreatePrefill, setActiveCreatePrefill] =
    useState<OptimierungCreatePrefill | null>(null)

  const [deleteTarget, setDeleteTarget] = useState<Optimierung | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [openMenuId, setOpenMenuId] = useState<string | null>(null)
  const [openLinksMenuId, setOpenLinksMenuId] = useState<string | null>(null)

  const [undoToast, setUndoToast] = useState<{
    visible: boolean
    message: string
    action: () => void
  } | null>(null)

  const [headerMenuMounted, setHeaderMenuMounted] = useState(false)
  useEffect(() => {
    setHeaderMenuMounted(true)
  }, [])

  useEffect(() => {
    if (!loadFailed) return
    toast({
      title: tCommon('loadFailed'),
      description: t('loadFailed'),
      variant: 'destructive',
    })
  }, [loadFailed, toast, t, tCommon])

  const load = useCallback(async () => {
    await refetchItems()
  }, [refetchItems])

  const persistItems = useCallback(async (next: Optimierung[]) => {
    setItems(next)
    try {
      await cacheOptimierungen(next)
    } catch (err) {
      console.warn('Optimierungen-Cache schreiben fehlgeschlagen:', err)
    }
  }, [setItems])

  const filtered = useMemo(() => {
    return items.filter((item) => {
      if (nurOffene && (item.status === 'erledigt' || item.status === 'verworfen')) {
        return false
      }
      if (filterPrio === 'ohne' && item.prioritaet != null) return false
      if (
        filterPrio !== 'alle' &&
        filterPrio !== 'ohne' &&
        item.prioritaet !== filterPrio
      ) {
        return false
      }
      return true
    })
  }, [items, nurOffene, filterPrio])

  const zeilen = useMemo<Zeile[]>(
    () =>
      STATUS_LIST_ORDER.flatMap((status) =>
        filtered.filter((item) => item.status === status).map((item) => ({ status, item }))
      ),
    [filtered]
  )
  const eintraege = useEinklappListe(zeilen, zeilenKey, `${loading}|${nurOffene}|${filterPrio}`)
  const grouped = STATUS_LIST_ORDER.map((status) => ({
    status,
    eintraege: eintraege.filter((e) => e.item.status === status),
  })).filter((g) => g.eintraege.length > 0)

  const openCreate = () => {
    setIsCreate(true)
    setEditing(null)
    setActiveCreatePrefill(null)
    setEditOpen(true)
  }

  useEffect(() => {
    if (!createPrefill || !canWrite || editOpen) return
    setIsCreate(true)
    setEditing(null)
    setActiveCreatePrefill(createPrefill)
    setEditOpen(true)
    onCreatePrefillConsumed?.()
  }, [createPrefill, canWrite, editOpen, onCreatePrefillConsumed])

  const openEdit = (item: Optimierung) => {
    setIsCreate(false)
    setEditing(item)
    setActiveCreatePrefill(null)
    setEditOpen(true)
  }

  const handleDelete = async () => {
    if (!deleteTarget) return
    setDeleting(true)
    try {
      const deletedId = deleteTarget.id
      const result = await mutate({
        table: 'optimierungen',
        action: 'delete',
        key: deletedId,
      })
      if (!result.ok && !result.queued) {
        toast({
          title: tc('deleteFailed'),
          description: result.error || tc('unknownError'),
          variant: 'destructive',
        })
        return
      }
      setDeleteTarget(null)
      if (editing?.id === deletedId) {
        setEditOpen(false)
        setEditing(null)
      }
      await persistItems(items.filter((i) => i.id !== deletedId))
      try {
        await removeCachedOptimierung(deletedId)
      } catch {
        /* ignore */
      }
      if (result.queued) showQueuedToast({ description: tToast('deleteQueued') })
      else toast({ title: tc('deleted') })
      if (!isOffline()) await load()
    } catch (e) {
      console.error(e)
      toast({
        title: tc('deleteFailed'),
        description: tc('networkError'),
        variant: 'destructive',
      })
    } finally {
      setDeleting(false)
    }
  }

  const patchStatus = useCallback(
    async (id: string, status: OptimierungStatus, previousStatus: OptimierungStatus) => {
      setItems((prev) =>
        prev.map((item) => (item.id === id ? { ...item, status } : item))
      )
      const result = await mutate({
        table: 'optimierungen',
        action: 'put',
        key: id,
        payload: { status },
      })
      if (!result.ok && !result.queued) {
        setItems((prev) =>
          prev.map((item) =>
            item.id === id ? { ...item, status: previousStatus } : item
          )
        )
        toast({
          title: tToast('statusFailed'),
          description: result.error || tc('unknownError'),
          variant: 'destructive',
        })
        return false
      }
      setItems((prev) => {
        const next = prev.map((item) =>
          item.id === id ? { ...item, status } : item
        )
        void cacheOptimierungen(next).catch(() => {})
        return next
      })
      if (result.queued) showQueuedToast()
      return true
    },
    [mutate, setItems, toast, tc, tToast]
  )

  const handleToggleErledigt = useCallback(
    async (item: Optimierung, checked: boolean) => {
      if (checked) {
        if (item.status === 'erledigt') return
        const previousStatus = item.status
        const ok = await patchStatus(item.id, 'erledigt', previousStatus)
        if (!ok) return
        const textPart = truncateForUndoToast(item.titel, 72)
        setUndoToast({
          visible: true,
          message: tToast('doneUndo', { titel: textPart }),
          action: () => {
            void patchStatus(item.id, previousStatus, 'erledigt')
          },
        })
        return
      }

      if (item.status !== 'erledigt') return
      await patchStatus(item.id, 'idee', 'erledigt')
    },
    [patchStatus, tToast]
  )

  const headerTrailingEl = headerMenuMounted ? headerTrailingRef?.current ?? null : null
  const headerActionsMenu =
    headerTrailingEl ? (
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-9 w-9 shrink-0 rounded-full border-0 bg-transparent text-foreground shadow-none hover:bg-neutral-100 focus-visible:ring-2 focus-visible:ring-primary/30"
            aria-label={tc('moreActions')}
          >
            <MoreVertical className="h-5 w-5" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="z-40 min-w-[12rem]">
          <DropdownMenuItem
            className="cursor-pointer gap-2"
            onSelect={() => setNurOffene((v) => !v)}
          >
            {nurOffene ? (
              <>
                <Eye className="h-4 w-4 shrink-0" />
                {tList('showClosed')}
              </>
            ) : (
              <>
                <EyeOff className="h-4 w-4 shrink-0" />
                {tList('onlyOpen')}
              </>
            )}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    ) : null

  return (
    <div className="flex flex-col gap-4 pt-4">
      {headerTrailingEl && headerActionsMenu
        ? createPortal(headerActionsMenu, headerTrailingEl)
        : null}

      <div className="flex flex-wrap gap-2 items-center">
        <Select
          value={filterPrio}
          onValueChange={(v) => setFilterPrio(v as OptimierungPrioritaet | 'alle' | 'ohne')}
        >
          <SelectTrigger className="w-[140px] h-8 text-xs">
            <SelectValue placeholder={tList('prioPlaceholder')} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="alle">{tList('prioAll')}</SelectItem>
            <SelectItem value="hoch">{t('prio.hoch')}</SelectItem>
            <SelectItem value="mittel">{t('prio.mittel')}</SelectItem>
            <SelectItem value="niedrig">{t('prio.niedrig')}</SelectItem>
            <SelectItem value="ohne">{tList('prioNone')}</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {loading ? (
        <ListSkeleton label={t('loading')} />
      ) : grouped.length === 0 ? (
        <BrandEmptyState
          className="min-h-[40vh]"
          illustration={
            items.length === 0 ? (
              <IdeaEmptyIllustration className={EMPTY_ILLUSTRATION_CLASS} />
            ) : (
              <SearchEmptyIllustration className={EMPTY_ILLUSTRATION_CLASS} />
            )
          }
          title={items.length === 0 ? tList('emptyTitle') : tc('noMatches')}
          description={
            items.length === 0 ? tList('emptyDescription') : tList('noMatchDescription')
          }
        />
      ) : (
        <div className="flex flex-col gap-4">
          {grouped.map(({ status, eintraege: gruppe }) => (
            <div key={status}>
              <h3 className="text-xs font-bold text-muted-foreground uppercase tracking-wider mb-3 px-1">
                {t(`status.${status}`)}
              </h3>
              <ul className="flex flex-col">
                {gruppe.map(({ key, item: zeile, bewegung }) => {
                  // Beim Einklappen den aktuellen Stand zeigen: Der Haken soll noch zu sehen sein
                  const item = items.find((i) => i.id === zeile.item.id) ?? zeile.item
                  const faelligLine = faelligkeitListLine(item, vacations)
                  const isErledigt = item.status === 'erledigt'
                  const linkCount = item.links?.length ?? 0
                  const fotoCount = item.foto_count ?? 0
                  return (
                    <li key={key}>
                      <EinklappZeile bewegung={bewegung}>
                        <ListTile
                          className={cn(
                            'mb-2 py-2 px-3 overflow-hidden transition-all duration-200',
                            bewegung !== 'zu' && (isErledigt ? 'opacity-60' : 'hover:shadow-md')
                          )}
                        >
                          <div className="flex items-start space-x-3">
                            <div className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center">
                              <Checkbox
                                id={`opt-check-${item.id}`}
                                checked={isErledigt}
                                disabled={!canWrite}
                                onCheckedChange={(v) => {
                                  if (!canWrite) return
                                  void handleToggleErledigt(item, v === true)
                                }}
                                className={OPT_CHECKBOX_CLASS}
                                aria-label={tList('markDoneAria', { titel: item.titel })}
                              />
                            </div>
                            <div className="flex-grow min-w-0">
                              <div className="flex items-start gap-2">
                                <Link
                                  href={`/tools/optimierungen/${item.id}`}
                                  className="flex min-w-0 flex-1 flex-col rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
                                >
                                  <div className="flex flex-wrap items-center gap-2">
                                    <span
                                      className={cn(
                                        'text-sm font-medium leading-none break-words',
                                        isErledigt
                                          ? 'line-through text-muted-foreground'
                                          : 'text-foreground'
                                      )}
                                    >
                                      {item.titel}
                                    </span>
                                    {item.prioritaet ? (
                                      <PrioritaetIcon prio={item.prioritaet} />
                                    ) : (
                                      <PrioritaetIcon prio="mittel" />
                                    )}
                                    {fotoCount > 0 ? (
                                      <span
                                        className="inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-orange-500 px-1.5 text-[10px] font-semibold leading-none text-white tabular-nums"
                                        aria-label={tList('fotosAria', { count: fotoCount })}
                                      >
                                        {fotoCount}
                                      </span>
                                    ) : null}
                                  </div>
                                  {faelligLine ? (
                                    <p className="text-xs text-muted-foreground mt-1 truncate">
                                      {faelligLine}
                                    </p>
                                  ) : null}
                                  {item.notiz ? (
                                    <p className="text-xs text-muted-foreground mt-0.5 line-clamp-2">
                                      {item.notiz}
                                    </p>
                                  ) : null}
                                </Link>
                                {linkCount > 0 ? (
                                  <DropdownMenu
                                    open={openLinksMenuId === item.id}
                                    onOpenChange={(o) =>
                                      setOpenLinksMenuId(o ? item.id : null)
                                    }
                                  >
                                    <DropdownMenuTrigger asChild>
                                      <button
                                        type="button"
                                        className="inline-flex h-5 shrink-0 items-center justify-center rounded-full bg-slate-100 px-1.5 text-slate-700 hover:bg-slate-200 transition-colors"
                                        title={tList('linksTitle', { count: linkCount })}
                                        aria-label={tList('linksAria', { count: linkCount })}
                                        onClick={(e) => e.stopPropagation()}
                                      >
                                        <Globe2 className="h-3 w-3" />
                                      </button>
                                    </DropdownMenuTrigger>
                                    <DropdownMenuContent align="start" className="max-w-[min(90vw,20rem)]">
                                      {(item.links ?? []).map((link) => (
                                        <DropdownMenuItem
                                          key={link.id}
                                          onSelect={() => {
                                            setOpenLinksMenuId(null)
                                            openExternalUrl(link.url)
                                          }}
                                          className="cursor-pointer"
                                        >
                                          <ExternalLink className="h-3.5 w-3.5 mr-2 shrink-0 text-muted-foreground" />
                                          <span className="truncate">{formatLinkMenuLabel(link.url)}</span>
                                        </DropdownMenuItem>
                                      ))}
                                    </DropdownMenuContent>
                                  </DropdownMenu>
                                ) : null}
                                {canWrite ? (
                                <DropdownMenu
                                  open={openMenuId === item.id}
                                  onOpenChange={(o) => setOpenMenuId(o ? item.id : null)}
                                >
                                  <DropdownMenuTrigger asChild>
                                    <Button
                                      variant="ghost"
                                      size="sm"
                                      className="h-8 w-8 p-0 shrink-0 -mt-1"
                                      aria-label={tc('actions')}
                                    >
                                      <MoreVertical className="h-4 w-4" />
                                    </Button>
                                  </DropdownMenuTrigger>
                                  <DropdownMenuContent align="end">
                                    <DropdownMenuItem
                                      onSelect={() => {
                                        setOpenMenuId(null)
                                        openEdit(item)
                                      }}
                                    >
                                      <Pencil className="h-4 w-4 mr-2" />
                                      {tc('edit')}
                                    </DropdownMenuItem>
                                    <DropdownMenuItem
                                      onSelect={() => {
                                        setOpenMenuId(null)
                                        setDeleteTarget(item)
                                      }}
                                      className="text-destructive focus:text-destructive"
                                    >
                                      <Trash2 className="h-4 w-4 mr-2" />
                                      {tc('delete')}
                                    </DropdownMenuItem>
                                  </DropdownMenuContent>
                                </DropdownMenu>
                                ) : null}
                              </div>
                            </div>
                          </div>
                        </ListTile>
                      </EinklappZeile>
                    </li>
                  )
                })}
              </ul>
            </div>
          ))}
        </div>
      )}

      {canWrite ? (
        <BrandFab onClick={openCreate} aria-label={tList('create')} />
      ) : null}

      <OptimierungEditDialog
        open={editOpen}
        onOpenChange={(open) => {
          setEditOpen(open)
          if (!open) {
            setEditing(null)
            setIsCreate(false)
            setActiveCreatePrefill(null)
          }
        }}
        isCreate={isCreate}
        item={editing}
        createPrefill={activeCreatePrefill}
        vacations={vacations}
        onSaved={async () => {
          await load()
        }}
        onDeleted={async (id) => {
          await persistItems(items.filter((i) => i.id !== id))
          try {
            await removeCachedOptimierung(id)
          } catch {
            /* ignore */
          }
          if (!isOffline()) await load()
        }}
      />

      {undoToast ? (
        <UndoToast
          isVisible={undoToast.visible}
          message={undoToast.message}
          onUndo={undoToast.action}
          onDismiss={() => setUndoToast(null)}
        />
      ) : null}

      <ConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null)
        }}
        title={tConfirm('deleteTitle')}
        description={
          deleteTarget
            ? tConfirm('deleteDescription', { titel: deleteTarget.titel })
            : tConfirm('deleteDescriptionFallback')
        }
        confirmLabel={tc('delete')}
        onConfirm={handleDelete}
        isLoading={deleting}
      />
    </div>
  )
}
