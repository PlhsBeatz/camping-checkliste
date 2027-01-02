'use client'

import { useTranslations } from 'next-intl'
import { toast } from 'sonner'
import { apiFehlertext } from '@/lib/api-fehlertext'
import { useAuth } from '@/components/auth-provider'
import { PageShell } from '@/components/page-shell'
import { SeiteLaedt } from '@/components/seite-laedt'
import { PageHeader } from '@/components/page-header'
import { BrandFab } from '@/components/brand-fab'
import { ListSkeleton } from '@/components/list-skeleton'
import { Suspense, useEffect, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import type { ApiResponse } from '@/lib/api-types'
import { Campingplatz, type CampingplatzFoto } from '@/lib/db/types'
import { CampingplaetzeTable } from '@/components/campingplaetze-table'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import {
  CampingplatzEditModal,
  type CampingplatzCreatePrefill,
} from '@/components/campingplatz-edit-modal'
import {  cacheCampingplatz } from '@/lib/offline-db'
import { useCampingplaetzeQuery } from '@/hooks/use-stammdaten-queries'
import { parseCoordParam } from '@/lib/share-target'

function CampingplaetzePageContent() {
  const ts = useTranslations('campingplaetze.seite')
  const tl = useTranslations('campingplaetze.loeschen')
  const router = useRouter()
  const searchParams = useSearchParams()
  const { canAccessConfig } = useAuth()
  const {
    data: items,
    isPending: isLoading,
    setData: setItems,
  } = useCampingplaetzeQuery()
  const [isBusy, setIsBusy] = useState(false)
  const [showDialog, setShowDialog] = useState(false)
  const [editTarget, setEditTarget] = useState<Campingplatz | null>(null)
  const [createPrefill, setCreatePrefill] = useState<CampingplatzCreatePrefill | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<Campingplatz | null>(null)
  const [archivePrompt, setArchivePrompt] = useState<Campingplatz | null>(null)

  const bearbeitenId = searchParams.get('bearbeiten')
  const shareCreate = searchParams.get('share') === '1'

  const refreshCampingplatzInList = async (id: string) => {
    try {
      const r = await fetch(`/api/campingplaetze/${id}`)
      const d = (await r.json()) as ApiResponse<{ campingplatz: Campingplatz; fotos: CampingplatzFoto[] }>
      if (d.success && d.data?.campingplatz) {
        const cp = d.data.campingplatz
        setItems((prev) => {
          const o = prev.filter((c) => c.id !== id)
          const prevCp = prev.find((c) => c.id === id)
          const merged: Campingplatz = {
            ...cp,
            route_from_home: cp.route_from_home ?? prevCp?.route_from_home,
          }
          return [...o, merged].sort((a, b) => a.name.localeCompare(b.name))
        })
        try {
          await cacheCampingplatz(cp)
        } catch (e) {
          console.warn('cacheCampingplatz failed:', e)
        }
      }
    } catch {
      /* ignore */
    }
  }

  const handleEdit = (item: Campingplatz) => {
    setEditTarget(item)
    setShowDialog(true)
  }

  useEffect(() => {
    if (!bearbeitenId || isLoading || items.length === 0 || showDialog) return
    const item = items.find((x) => x.id === bearbeitenId)
    if (item) {
      handleEdit(item)
    }
    // Filter-Query (land, bundesland, …) behalten, nur bearbeiten entfernen
    const params = new URLSearchParams(searchParams.toString())
    params.delete('bearbeiten')
    const qs = params.toString()
    router.replace(qs ? `/campingplaetze?${qs}` : '/campingplaetze', { scroll: false })
    // handleEdit bewusst ausgelassen: einmaliges Öffnen per ?bearbeiten=
  }, [bearbeitenId, isLoading, items, showDialog, router, searchParams])

  useEffect(() => {
    if (!shareCreate || !canAccessConfig || showDialog) return
    const lat = parseCoordParam(searchParams.get('lat'))
    const lng = parseCoordParam(searchParams.get('lng'))
    const prefill: CampingplatzCreatePrefill = {
      name: searchParams.get('name')?.trim() || '',
      webseite: searchParams.get('webseite')?.trim() || '',
      adresse: searchParams.get('adresse')?.trim() || '',
      lat,
      lng,
    }
    setEditTarget(null)
    setCreatePrefill(prefill)
    setShowDialog(true)
    const params = new URLSearchParams(searchParams.toString())
    for (const key of ['share', 'name', 'webseite', 'adresse', 'lat', 'lng', 'ort', 'placeId']) {
      params.delete(key)
    }
    const qs = params.toString()
    router.replace(qs ? `/campingplaetze?${qs}` : '/campingplaetze', { scroll: false })
  }, [shareCreate, canAccessConfig, showDialog, router, searchParams])

  const handleAdd = () => {
    setEditTarget(null)
    setCreatePrefill(null)
    setShowDialog(true)
  }

  const handleDeleteOrArchive = (item: Campingplatz) => {
    setDeleteTarget(item)
  }

  const executeDelete = async () => {
    if (!deleteTarget) return
    const target = deleteTarget
    setIsBusy(true)
    try {
      const res = await fetch(`/api/campingplaetze?id=${target.id}`, {
        method: 'DELETE',
      })
      if (res.status === 409) {
        const data = (await res.json()) as { requireArchive?: boolean; error?: string }
        if (data.requireArchive) {
          setArchivePrompt(target)
        } else {
          toast.error(tl('nichtMoeglich'), { description: apiFehlertext(data) })
        }
      } else {
        const data = (await res.json()) as { success?: boolean; error?: string; archived?: boolean }
        if (!data.success) {
          toast.error(tl('fehler'), { description: apiFehlertext(data) })
        } else {
          if (data.archived) {
            setItems((prev) =>
              prev.map((c) =>
                c.id === target.id ? { ...c, is_archived: true } : c
              )
            )
          } else {
            setItems((prev) => prev.filter((c) => c.id !== target.id))
          }
        }
      }
    } catch (error) {
      console.error('Failed to delete campingplatz:', error)
      toast.error(tl('fehler'))
    } finally {
      setIsBusy(false)
      setDeleteTarget(null)
    }
  }

  const executeArchive = async () => {
    if (!archivePrompt) return
    const target = archivePrompt
    setIsBusy(true)
    try {
      const res = await fetch(
        `/api/campingplaetze?id=${target.id}&forceArchive=true`,
        {
          method: 'DELETE',
        }
      )
      const data = (await res.json()) as { success?: boolean; error?: string }
      if (!data.success) {
        toast.error(tl('archivFehler'), { description: apiFehlertext(data) })
      } else {
        setItems((prev) =>
          prev.map((c) => (c.id === target.id ? { ...c, is_archived: true } : c))
        )
      }
    } catch (error) {
      console.error('Failed to archive campingplatz:', error)
      toast.error(tl('archivFehler'))
    } finally {
      setIsBusy(false)
      setArchivePrompt(null)
    }
  }

  return (
    <PageShell rahmen containerClassName="space-y-6">
      <PageHeader title={ts('titel')} hilfe="campingplaetze" />

      {isLoading ? (
        <ListSkeleton thumb label={ts('laedt')} />
      ) : (
        <CampingplaetzeTable
          items={items}
          onEdit={handleEdit}
          onDelete={handleDeleteOrArchive}
          onRowClick={(item) => router.push(`/campingplaetze/${item.id}`)}
        />
      )}

      {canAccessConfig && (
        <BrandFab onClick={handleAdd} aria-label={ts('hinzufuegen')} />
      )}

      <CampingplatzEditModal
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
        initialCampingplatz={editTarget}
        createPrefill={createPrefill}
        onSaved={(saved) => {
          setItems((prev) => {
            const others = prev.filter((c) => c.id !== saved.id)
            const prevMatch = prev.find((c) => c.id === saved.id)
            const merged: Campingplatz = {
              ...saved,
              urlaube_zuordnungen:
                saved.urlaube_zuordnungen ?? prevMatch?.urlaube_zuordnungen ?? 0,
              route_from_home: saved.route_from_home ?? prevMatch?.route_from_home,
            }
            return [...others, merged].sort((a, b) => a.name.localeCompare(b.name))
          })
        }}
        onRefreshCampingplatz={refreshCampingplatzInList}
      />

      <ConfirmDialog
        open={!!deleteTarget}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null)
        }}
        title={tl('titel')}
        description={tl('frage', { name: deleteTarget?.name ?? '' })}
        onConfirm={executeDelete}
        isLoading={isBusy}
      />

      <ConfirmDialog
        open={!!archivePrompt}
        onOpenChange={(open) => {
          if (!open) setArchivePrompt(null)
        }}
        title={tl('archivTitel')}
        description={tl('archivFrage')}
        confirmLabel={tl('archivieren')}
        loadingLabel={tl('archiviert')}
        onConfirm={executeArchive}
        isLoading={isBusy}
      />
    </PageShell>
  )
}

function CampingplaetzeLoadingFallback() {
  const ts = useTranslations('campingplaetze.seite')
  return (
    <SeiteLaedt title={ts('titel')}>
      <ListSkeleton thumb label={ts('laedt')} />
    </SeiteLaedt>
  )
}

export default function CampingplaetzePage() {
  return (
    <Suspense fallback={<CampingplaetzeLoadingFallback />}>
      <CampingplaetzePageContent />
    </Suspense>
  )
}

