'use client'

import { useCallback, useEffect, useState } from 'react'
import { useParams, useRouter } from 'next/navigation'
import Link from 'next/link'
import Image from 'next/image'
import { useTranslations } from 'next-intl'
import { PageShell } from '@/components/page-shell'
import { OptimierungDetailSkeleton } from '@/components/optimierung-detail-skeleton'
import { PageHeader } from '@/components/page-header'
import { BackLink } from '@/components/back-link'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { UndoToast } from '@/components/undo-toast'
import {
  CheckCircle2,
  ExternalLink,
  MoreVertical,
  Pencil,
  Trash2,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { useAuth } from '@/components/auth-provider'
import type { ApiResponse } from '@/lib/api-types'
import type { Optimierung, OptimierungFoto, OptimierungStatus } from '@/lib/db/types'
import {
  getCachedOptimierungen,
} from '@/lib/offline-sync'
import {
  cacheOptimierung,
  cacheOptimierungen,
  removeCachedOptimierung,
} from '@/lib/offline-db'
import { showOfflineToast, showQueuedToast } from '@/lib/offline-toast'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useVacationsQuery } from '@/hooks/use-stammdaten-queries'
import { fetchApiData } from '@/lib/api-query'
import { queryKeys } from '@/lib/query-keys'
import { useOptimisticMutation } from '@/hooks/use-optimistic-mutation'
import { useToast } from '@/hooks/use-toast'
import { OptimierungEditDialog } from '@/components/optimierung-edit-dialog'
import { PhotoLightbox } from '@/components/photo-lightbox'
import {
  formatLinkMenuLabel,
  openExternalUrl,
  optimierungFotoSrc,
  PrioritaetIcon,
  truncateForUndoToast,
  useFaelligkeitTexte,
} from '@/components/optimierung-shared'

function StatusHeader({ item }: { item: Optimierung }) {
  const t = useTranslations('optimierungen')
  const isClosed = item.status === 'erledigt' || item.status === 'verworfen'
  return (
    <div
      className={cn(
        'rounded-t-lg px-4 py-2.5 text-center md:py-4',
        isClosed
          ? 'bg-[hsl(103,32%,88%)] text-brand-heading dark:bg-green-950/50 dark:text-brand-heading'
          : 'bg-primary text-white'
      )}
    >
      <p className="text-lg font-bold tracking-tight md:text-2xl">{t(`status.${item.status}`)}</p>
      {item.prioritaet ? (
        <p
          className={cn(
            'mt-0.5 text-xs md:text-sm',
            isClosed ? 'opacity-80' : 'text-white/85'
          )}
        >
          {t('detail.prioLine', { prio: t(`prio.${item.prioritaet}`) })}
        </p>
      ) : null}
    </div>
  )
}

const EMPTY_FOTOS: OptimierungFoto[] = []

/**
 * Optimierung laden; bei Fehler/offline aus IndexedDB. `null` = nicht gefunden.
 */
async function loadOptimierung(id: string, cachedHint: string): Promise<Optimierung | null> {
  try {
    const res = await fetch(`/api/optimierungen/${encodeURIComponent(id)}`, { cache: 'no-store' })
    const json = (await res.json()) as ApiResponse<Optimierung>
    if (res.ok && json.success && json.data) {
      await cacheOptimierung(json.data).catch(() => undefined)
      return json.data
    }
  } catch (e) {
    console.error(e)
  }
  const hit = (await getCachedOptimierungen().catch(() => [])).find((o) => o.id === id) ?? null
  if (hit) {
    showOfflineToast({ description: cachedHint })
  }
  return hit
}

export default function OptimierungDetailPage() {
  const params = useParams()
  const id = typeof params.id === 'string' ? params.id : ''
  const router = useRouter()
  const t = useTranslations('optimierungen')
  const tDetail = useTranslations('optimierungen.detail')
  const tToast = useTranslations('optimierungen.toast')
  const tc = useTranslations('common')
  const tConfirm = useTranslations('optimierungen.confirm')
  const tCommon = useTranslations('common')
  const { listLine: faelligkeitListLine } = useFaelligkeitTexte()
  const { toast } = useToast()
  const { mutate } = useOptimisticMutation()
  const { canReadOptimierung, canWriteOptimierung, loading: authLoading } = useAuth()
  const queryClient = useQueryClient()
  const detailKey = queryKeys.optimierungen.detail(id)
  const itemQuery = useQuery({
    queryKey: detailKey,
    enabled: !!id,
    queryFn: () => loadOptimierung(id, t('cachedItem')),
  })
  const item = itemQuery.data ?? null
  const notFound = itemQuery.isSuccess && itemQuery.data === null
  const loading = !!id && itemQuery.isPending
  const setItem = useCallback(
    (update: (prev: Optimierung | null) => Optimierung | null) => {
      queryClient.setQueryData<Optimierung | null>(queryKeys.optimierungen.detail(id), (prev) =>
        update(prev ?? null)
      )
    },
    [queryClient, id]
  )
  const fotosQuery = useQuery({
    queryKey: queryKeys.optimierungen.fotos(id),
    enabled: !!id,
    queryFn: async () => {
      try {
        return await fetchApiData<OptimierungFoto[]>(
          `/api/optimierungen/${encodeURIComponent(id)}/fotos`,
          { cache: 'no-store' }
        )
      } catch {
        return [] as OptimierungFoto[]
      }
    },
  })
  const fotos = fotosQuery.data ?? EMPTY_FOTOS
  const { data: vacations } = useVacationsQuery()
  const [editOpen, setEditOpen] = useState(false)
  const [lightboxId, setLightboxId] = useState<string | null>(null)
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false)
  const [deleteBusy, setDeleteBusy] = useState(false)
  const [undoToast, setUndoToast] = useState<{
    visible: boolean
    message: string
    action: () => void
  } | null>(null)

  useEffect(() => {
    if (authLoading) return
    if (!canReadOptimierung) {
      router.replace('/')
    }
  }, [authLoading, canReadOptimierung, router])

  const refetchItem = itemQuery.refetch
  const refetchFotos = fotosQuery.refetch
  const load = useCallback(async () => {
    if (!id) return
    await Promise.all([refetchItem(), refetchFotos()])
  }, [id, refetchItem, refetchFotos])

  const patchStatus = useCallback(
    async (id: string, status: OptimierungStatus, previousStatus: OptimierungStatus) => {
      setItem((prev) =>
        prev && prev.id === id ? { ...prev, status } : prev
      )
      const result = await mutate({
        table: 'optimierungen',
        action: 'put',
        key: id,
        payload: { status },
      })
      if (!result.ok && !result.queued) {
        setItem((prev) =>
          prev && prev.id === id ? { ...prev, status: previousStatus } : prev
        )
        toast({
          title: tToast('statusFailed'),
          description: result.error || tc('unknownError'),
          variant: 'destructive',
        })
        return false
      }
      setItem((prev) => {
        if (!prev || prev.id !== id) return prev
        const next = { ...prev, status }
        void cacheOptimierung(next).catch(() => {})
        return next
      })
      if (result.queued) showQueuedToast()
      return true
    },
    [mutate, setItem, toast, tc, tToast]
  )

  const handleToggleErledigt = useCallback(
    async (checked: boolean) => {
      if (!item || !canWriteOptimierung) return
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
    [canWriteOptimierung, item, patchStatus, tToast]
  )

  const handleDelete = async () => {
    if (!item) return
    setDeleteBusy(true)
    try {
      const result = await mutate({
        table: 'optimierungen',
        action: 'delete',
        key: item.id,
      })
      if (!result.ok && !result.queued) {
        toast({
          title: tc('deleteFailed'),
          description: result.error || tc('unknownError'),
          variant: 'destructive',
        })
        return
      }
      try {
        const cached = await getCachedOptimierungen()
        await cacheOptimierungen(cached.filter((o) => o.id !== item.id))
        await removeCachedOptimierung(item.id)
      } catch {
        /* ignore */
      }
      if (result.queued) {
        showQueuedToast({ description: tToast('deleteQueued') })
      }
      router.push('/tools/optimierungen')
    } catch (e) {
      console.error(e)
      toast({
        title: tc('deleteFailed'),
        description: tc('networkError'),
        variant: 'destructive',
      })
    } finally {
      setDeleteBusy(false)
      setShowDeleteConfirm(false)
    }
  }

  if (!id) return null

  const faelligLine = item ? faelligkeitListLine(item, vacations) : null
  const links = item?.links ?? []
  const subtitle = item ? t(`status.${item.status}`) : tCommon('emptyValue')
  const showContentLoading = loading || authLoading || !canReadOptimierung

  return (
    <PageShell rahmen containerClassName="space-y-6">
      <PageHeader
        title={item?.titel ?? t('itemFallbackTitle')}
        subtitle={subtitle}
        actions={
          canWriteOptimierung && item ? (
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
              <DropdownMenuContent align="end" className="z-30 min-w-[10rem]">
                <DropdownMenuItem
                  className="cursor-pointer gap-2"
                  onClick={() => setEditOpen(true)}
                >
                  <Pencil className="h-4 w-4" />
                  {tc('edit')}
                </DropdownMenuItem>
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

          {showContentLoading ? (
            <OptimierungDetailSkeleton label={tCommon('laedt')} />
          ) : notFound || !item ? (
            <div className="rounded-lg border border-destructive/50 bg-destructive/10 p-4 text-sm">
              {tDetail('notFound')}{' '}
              <Link href="/tools/optimierungen" className="underline">
                {tDetail('backToList')}
              </Link>
            </div>
          ) : (
            <>
              <div>
                <BackLink
                  href="/tools/optimierungen"
                  visible="always"
                  variant="labeled"
                  label={tDetail('toList')}
                />
              </div>

              <Card className="overflow-hidden rounded-lg border shadow-sm bg-card">
                <StatusHeader item={item} />
                <CardContent className="space-y-6 p-4 pt-4 md:p-6 md:pt-6">
                  <section className="space-y-3">
                    <h2 className="text-sm font-semibold text-brand-heading">{tc('details')}</h2>
                    <dl className="space-y-2 text-sm">
                      <div className="flex flex-wrap items-center gap-x-2">
                        <dt className="text-muted-foreground shrink-0">{tDetail('statusLabel')}</dt>
                        <dd>{t(`status.${item.status}`)}</dd>
                      </div>
                      <div className="flex flex-wrap items-center gap-x-2">
                        <dt className="text-muted-foreground shrink-0">{tDetail('prioLabel')}</dt>
                        <dd className="inline-flex items-center gap-1.5">
                          <PrioritaetIcon prio={item.prioritaet ?? 'mittel'} />
                          {t(`prio.${item.prioritaet ?? 'mittel'}`)}
                        </dd>
                      </div>
                      {faelligLine ? (
                        <div className="flex flex-wrap gap-x-2">
                          <dt className="text-muted-foreground shrink-0">{tDetail('faelligkeitLabel')}</dt>
                          <dd>{faelligLine}</dd>
                        </div>
                      ) : null}
                    </dl>
                  </section>

                  {item.notiz ? (
                    <section className="space-y-3">
                      <h2 className="text-sm font-semibold text-brand-heading">{tDetail('notiz')}</h2>
                      <p className="text-sm whitespace-pre-wrap">{item.notiz}</p>
                    </section>
                  ) : null}

                  {links.length > 0 ? (
                    <section className="space-y-3">
                      <h2 className="text-sm font-semibold text-brand-heading">{tDetail('links')}</h2>
                      <ul className="flex flex-col gap-2">
                        {links.map((link) => (
                          <li key={link.id}>
                            <button
                              type="button"
                              onClick={() => openExternalUrl(link.url)}
                              className="inline-flex max-w-full items-center gap-2 text-sm text-brand-heading hover:underline"
                            >
                              <ExternalLink className="h-4 w-4 shrink-0" />
                              <span className="truncate">{formatLinkMenuLabel(link.url, 72)}</span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    </section>
                  ) : null}

                  <section className="space-y-3">
                    <h2 className="text-sm font-semibold text-brand-heading">{tDetail('fotos')}</h2>
                    {fotos.length === 0 ? (
                      <p className="text-sm text-muted-foreground">{tDetail('noFotos')}</p>
                    ) : (
                      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                        {fotos.map((f) => (
                          <button
                            key={f.id}
                            type="button"
                            className="relative aspect-[4/3] w-full overflow-hidden rounded-xl border bg-muted text-left outline-none ring-offset-2 transition hover:opacity-95 focus-visible:ring-2 focus-visible:ring-primary"
                            onClick={() => setLightboxId(f.id)}
                            aria-label={tDetail('fotoZoom')}
                          >
                            <Image
                              src={optimierungFotoSrc(f.id)}
                              alt=""
                              width={800}
                              height={600}
                              unoptimized
                              className="h-full w-full object-cover"
                            />
                          </button>
                        ))}
                      </div>
                    )}
                  </section>

                  {canWriteOptimierung ? (
                    <div className="flex justify-end">
                      <Button
                        type="button"
                        variant={item.status === 'erledigt' ? 'outline' : 'default'}
                        className={cn(
                          item.status === 'erledigt'
                            ? 'border-primary/40 bg-card text-brand-heading hover:bg-muted'
                            : 'bg-primary text-white hover:bg-[rgb(38,68,25)]'
                        )}
                        onClick={() => {
                          void handleToggleErledigt(item.status !== 'erledigt')
                        }}
                      >
                        <CheckCircle2 className="h-4 w-4 mr-2" />
                        {item.status === 'erledigt'
                          ? tDetail('undoDone')
                          : tDetail('markDone')}
                      </Button>
                    </div>
                  ) : null}
                </CardContent>
              </Card>
            </>
          )}

      <PhotoLightbox
        fotos={fotos}
        openId={lightboxId}
        onOpenIdChange={setLightboxId}
        imageSrc={optimierungFotoSrc}
      />

      <OptimierungEditDialog
        open={editOpen}
        onOpenChange={setEditOpen}
        isCreate={false}
        item={item}
        vacations={vacations}
        onSaved={async () => {
          await load()
        }}
        onDeleted={async (deletedId) => {
          try {
            const cached = await getCachedOptimierungen()
            await cacheOptimierungen(cached.filter((o) => o.id !== deletedId))
          } catch {
            /* ignore */
          }
          router.push('/tools/optimierungen')
        }}
      />

      <ConfirmDialog
        open={showDeleteConfirm}
        onOpenChange={setShowDeleteConfirm}
        title={tConfirm('deleteTitle')}
        description={
          item
            ? tConfirm('deleteDescription', { titel: item.titel })
            : tConfirm('deleteDescriptionFallback')
        }
        confirmLabel={tc('delete')}
        onConfirm={handleDelete}
        isLoading={deleteBusy}
      />

      {undoToast ? (
        <UndoToast
          isVisible={undoToast.visible}
          message={undoToast.message}
          onUndo={undoToast.action}
          onDismiss={() => setUndoToast(null)}
        />
      ) : null}
    </PageShell>
  )
}
