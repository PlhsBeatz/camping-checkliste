'use client'

import { apiFehlertext } from '@/lib/api-fehlertext'
import { useAuth } from '@/components/auth-provider'
import { Button } from '@/components/ui/button'
import { PageShell } from '@/components/page-shell'
import { SeiteLaedt } from '@/components/seite-laedt'
import { PageHeader } from '@/components/page-header'
import { BrandFab } from '@/components/brand-fab'
import { ListSkeleton } from '@/components/list-skeleton'
import { MoreVertical, Download } from 'lucide-react'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Suspense, useEffect, useState } from 'react'
import { toast } from 'sonner'
import { useTranslations } from 'next-intl'
import { useRouter, useSearchParams } from 'next/navigation'
import { Rastplatz } from '@/lib/db/types'
import { RastplaetzeTable } from '@/components/rastplaetze-table'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { RastplatzEditModal } from '@/components/rastplatz-edit-modal'
import { getCachedRastplaetze } from '@/lib/offline-sync'
import { cacheRastplaetze } from '@/lib/offline-db'
import { useOfflineApiQuery } from '@/hooks/use-offline-api-query'
import { queryKeys } from '@/lib/query-keys'
import { buildGpxWaypoints, downloadGpx } from '@/lib/maps-export'
import { parseCoordParam } from '@/lib/share-target'

function RastplaetzePageContent() {
  const t = useTranslations('rastplaetze')
  const tc = useTranslations('common')
  const router = useRouter()
  const searchParams = useSearchParams()
  const { canAccessConfig } = useAuth()
  const { data: items, isPending: isLoading, setData: setItems } = useOfflineApiQuery<Rastplatz[]>({
    queryKey: queryKeys.rastplaetze.list(true),
    url: '/api/rastplaetze?includeArchived=true',
    cacheWrite: cacheRastplaetze,
    cacheRead: getCachedRastplaetze,
    empty: [],
  })
  const [isDeleting, setIsDeleting] = useState(false)
  const [showDialog, setShowDialog] = useState(false)
  const [editTarget, setEditTarget] = useState<Rastplatz | null>(null)
  const [createPrefill, setCreatePrefill] = useState<Partial<{
    name: string
    adresse: string
    lat: number | null
    lng: number | null
    google_place_id: string | null
  }> | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<Rastplatz | null>(null)
  const shareCreate = searchParams.get('share') === '1'

  useEffect(() => {
    if (!shareCreate || !canAccessConfig || showDialog) return
    const lat = parseCoordParam(searchParams.get('lat'))
    const lng = parseCoordParam(searchParams.get('lng'))
    const placeId = searchParams.get('placeId')?.trim() || null
    setEditTarget(null)
    setCreatePrefill({
      name: searchParams.get('name')?.trim() || '',
      adresse: searchParams.get('adresse')?.trim() || '',
      lat,
      lng,
      google_place_id: placeId,
    })
    setShowDialog(true)
    const params = new URLSearchParams(searchParams.toString())
    for (const key of ['share', 'name', 'adresse', 'lat', 'lng', 'placeId']) {
      params.delete(key)
    }
    const qs = params.toString()
    router.replace(qs ? `/rastplaetze?${qs}` : '/rastplaetze', { scroll: false })
  }, [shareCreate, canAccessConfig, showDialog, router, searchParams])

  const handleAdd = () => {
    setEditTarget(null)
    setCreatePrefill(null)
    setShowDialog(true)
  }

  const handleEdit = (item: Rastplatz) => {
    setEditTarget(item)
    setShowDialog(true)
  }

  const handleDelete = (item: Rastplatz) => {
    setDeleteTarget(item)
  }

  const executeDelete = async () => {
    if (!deleteTarget) return
    setIsDeleting(true)
    try {
      const res = await fetch(`/api/rastplaetze?id=${deleteTarget.id}`, { method: 'DELETE' })
      const data = (await res.json()) as { success?: boolean; error?: string }
      if (!data.success) {
        toast.error(t('seite.loeschenFehler'), { description: apiFehlertext(data) })
      } else {
        setItems((prev) => prev.filter((r) => r.id !== deleteTarget.id))
      }
    } catch (error) {
      console.error('Failed to delete rastplatz:', error)
      toast.error(t('seite.loeschenFehler'))
    } finally {
      setDeleteTarget(null)
      setIsDeleting(false)
    }
  }

  const handleSaved = (saved: Rastplatz) => {
    setItems((prev) => {
      const rest = prev.filter((r) => r.id !== saved.id)
      return [...rest, saved].sort((a, b) => a.name.localeCompare(b.name))
    })
  }

  const handleExportGpx = () => {
    const gpx = buildGpxWaypoints(items.filter((r) => r.bewertung === 'empfehlung' && !r.is_archived))
    downloadGpx(gpx, 'rastplaetze-empfehlungen.gpx')
  }

  return (
    <PageShell rahmen containerClassName="space-y-6">
      <PageHeader
        title={t('seite.titel')}
        hilfe="rastplaetze"
        actions={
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
            <DropdownMenuContent align="end" className="z-40 min-w-[10rem]">
              <DropdownMenuItem
                className="cursor-pointer gap-2"
                onSelect={handleExportGpx}
              >
                <Download className="h-4 w-4 shrink-0" />
                {t('gpxExport')}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        }
      />

      {isLoading ? (
        <ListSkeleton label={t('seite.laedt')} />
      ) : (
        <RastplaetzeTable
          items={items}
          onEdit={canAccessConfig ? handleEdit : () => {}}
          onDelete={canAccessConfig ? handleDelete : () => {}}
        />
      )}

      {canAccessConfig && (
        <BrandFab onClick={handleAdd} aria-label={t('seite.hinzufuegen')} />
      )}

      {canAccessConfig && (
        <RastplatzEditModal
          open={showDialog}
          onOpenChange={(next) => {
            if (!next) {
              setEditTarget(null)
              setCreatePrefill(null)
              setShowDialog(false)
            } else {
              setShowDialog(true)
            }
          }}
          initialRastplatz={editTarget}
          prefilled={createPrefill}
          onSaved={handleSaved}
        />
      )}

      <ConfirmDialog
        open={!!deleteTarget}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null)
        }}
        title={t('seite.loeschenTitel')}
        description={t('seite.loeschenFrage', { name: deleteTarget?.name ?? '' })}
        onConfirm={() => void executeDelete()}
        isLoading={isDeleting}
      />
    </PageShell>
  )
}

function RastplaetzeLoadingFallback() {
  const t = useTranslations('rastplaetze')
  return (
    <SeiteLaedt title={t('seite.titel')}>
      <ListSkeleton label={t('seite.laedt')} />
    </SeiteLaedt>
  )
}

export default function RastplaetzePage() {
  return (
    <Suspense fallback={<RastplaetzeLoadingFallback />}>
      <RastplaetzePageContent />
    </Suspense>
  )
}
