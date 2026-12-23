'use client'

import { Suspense, useCallback, useEffect, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { useAuth } from '@/components/auth-provider'
import { PageShell } from '@/components/page-shell'
import { PageHeader } from '@/components/page-header'
import { Button } from '@/components/ui/button'
import { BrandFab } from '@/components/brand-fab'
import { BrandSpinner } from '@/components/brand-spinner'
import { CardGridSkeleton } from '@/components/list-skeleton'
import { X } from 'lucide-react'
import { useQuery } from '@tanstack/react-query'
import type { ApiResponse } from '@/lib/api-types'
import { fetchApiData } from '@/lib/api-query'
import { queryKeys } from '@/lib/query-keys'
import {
  useCategoriesQuery,
  useEquipmentItemsQuery,
  useMainCategoriesQuery,
  useTransportVehiclesQuery,
} from '@/hooks/use-stammdaten-queries'
import type { Faelligkeit, FaelligkeitDashboard } from '@/lib/db/wartung'
import { FaelligkeitDashboardView } from '@/components/wartung/faelligkeit-dashboard'
import { FaelligkeitFormDialog } from '@/components/wartung/faelligkeit-form-dialog'
import { FaelligkeitQuittierungDialog } from '@/components/wartung/faelligkeit-quittierung-dialog'
import { FaelligkeitHistorieList } from '@/components/wartung/faelligkeit-historie-list'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { flattenFaelligkeitDashboard } from '@/lib/faelligkeit-time-groups'
import { getCachedFaelligkeiten } from '@/lib/offline-sync'
import { cacheFaelligkeiten } from '@/lib/offline-db'

/** Dashboard laden und Fälligkeiten in IndexedDB spiegeln; offline aus dem Cache gruppieren. */
async function loadFaelligkeitDashboard(): Promise<FaelligkeitDashboard> {
  try {
    const data = await fetchApiData<FaelligkeitDashboard>('/api/faelligkeiten/dashboard', {
      cache: 'no-store',
    })
    await cacheFaelligkeiten([
      ...data.ueberfaellig,
      ...data.bald_faellig,
      ...data.ok,
      ...data.nur_info,
    ]).catch((e) => console.warn('cacheFaelligkeiten failed:', e))
    return data
  } catch (error) {
    const cached = await getCachedFaelligkeiten()
    if (cached.length === 0) throw error
    const d: FaelligkeitDashboard = { ueberfaellig: [], bald_faellig: [], ok: [], nur_info: [] }
    for (const item of cached) d[item.ampel_status ?? 'ok'].push(item)
    return d
  }
}

function WartungPageContent() {
  const t = useTranslations('wartung')
  const tCommon = useTranslations('common')
  const router = useRouter()
  const searchParams = useSearchParams()
  const { canReadWartung, canWriteWartung, loading: authLoading } = useAuth()
  const queryEnabled = !authLoading && canReadWartung
  const dashboardQuery = useQuery({
    queryKey: queryKeys.faelligkeiten.dashboard,
    enabled: queryEnabled,
    queryFn: loadFaelligkeitDashboard,
  })
  const dashboard = dashboardQuery.data ?? null
  const { data: equipment } = useEquipmentItemsQuery()
  const { data: categories } = useCategoriesQuery()
  const { data: mainCategories } = useMainCategoriesQuery()
  const { data: transports } = useTransportVehiclesQuery()
  const loading = queryEnabled && dashboardQuery.isPending

  const [formOpen, setFormOpen] = useState(false)
  const [editItem, setEditItem] = useState<Faelligkeit | null>(null)
  const [quittItem, setQuittItem] = useState<Faelligkeit | null>(null)
  const [historieItem, setHistorieItem] = useState<Faelligkeit | null>(null)
  const [deleteItem, setDeleteItem] = useState<Faelligkeit | null>(null)
  const [initialEquipmentId, setInitialEquipmentId] = useState<string | null>(null)
  const [initialEquipmentName, setInitialEquipmentName] = useState<string | null>(null)
  const [initialTransportId, setInitialTransportId] = useState<string | null>(null)

  useEffect(() => {
    if (authLoading) return
    if (!canReadWartung) {
      router.replace('/')
    }
  }, [authLoading, canReadWartung, router])

  const refetchDashboard = dashboardQuery.refetch
  const refreshDashboard = useCallback(async () => {
    await refetchDashboard()
  }, [refetchDashboard])

  const handleEdit = (item: Faelligkeit) => {
    setEditItem(item)
    setInitialEquipmentId(null)
    setInitialEquipmentName(null)
    setInitialTransportId(null)
    setFormOpen(true)
  }

  const handleNew = () => {
    setEditItem(null)
    setInitialEquipmentId(null)
    setInitialEquipmentName(null)
    setInitialTransportId(null)
    setFormOpen(true)
  }

  const handleDelete = async () => {
    if (!deleteItem) return
    const id = deleteItem.id
    setDeleteItem(null)
    try {
      const res = await fetch(`/api/faelligkeiten/${id}`, { method: 'DELETE' })
      const data = (await res.json()) as ApiResponse<unknown>
      if (!res.ok || !data.success) {
        console.error('Fälligkeit löschen fehlgeschlagen:', data.error)
        return
      }
      await refreshDashboard()
    } catch (error) {
      console.error('Fälligkeit löschen fehlgeschlagen:', error)
    }
  }

  const neuParam = searchParams.get('neu')
  const equipmentParam = searchParams.get('equipment')
  const transportParam = searchParams.get('transport')
  const bearbeitenParam = searchParams.get('bearbeiten')
  const filterTransportId = transportParam && !neuParam ? transportParam : null

  const filterTransportName =
    filterTransportId != null
      ? transports.find((t) => t.id === filterTransportId)?.name
      : null

  useEffect(() => {
    if (loading || formOpen || neuParam !== '1' || !canWriteWartung) return

    setEditItem(null)
    if (equipmentParam) {
      setInitialEquipmentId(equipmentParam)
      setInitialTransportId(null)
      const eq = equipment.find((e) => e.id === equipmentParam)
      setInitialEquipmentName(eq?.was ?? null)
    } else if (transportParam) {
      setInitialEquipmentId(null)
      setInitialEquipmentName(null)
      setInitialTransportId(transportParam)
    } else {
      setInitialEquipmentId(null)
      setInitialEquipmentName(null)
      setInitialTransportId(null)
    }
    setFormOpen(true)
    const nextUrl = filterTransportId
      ? `/tools/wartung?transport=${encodeURIComponent(filterTransportId)}`
      : '/tools/wartung'
    router.replace(nextUrl, { scroll: false })
  }, [
    neuParam,
    equipmentParam,
    transportParam,
    filterTransportId,
    loading,
    formOpen,
    canWriteWartung,
    equipment,
    router,
  ])

  useEffect(() => {
    if (loading || formOpen || !bearbeitenParam || !canWriteWartung || !dashboard) return

    const all = flattenFaelligkeitDashboard(dashboard)
    const item = all.find((f) => f.id === bearbeitenParam)
    if (item) {
      setEditItem(item)
      setInitialEquipmentId(null)
      setInitialEquipmentName(null)
      setInitialTransportId(null)
      setFormOpen(true)
    }
    router.replace('/tools/wartung', { scroll: false })
  }, [bearbeitenParam, loading, formOpen, canWriteWartung, dashboard, router])

  if (authLoading || !canReadWartung) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <p className="text-muted-foreground text-sm">{tCommon('pageLoading')}</p>
      </div>
    )
  }

  return (
    <PageShell rahmen containerClassName="space-y-6">
      <PageHeader title={t('title')} />

          {loading ? (
            <CardGridSkeleton label={t('loading')} />
          ) : dashboard ? (
            <>
              {filterTransportId && (
                <div className="mb-4 flex items-center justify-between gap-2 rounded-lg border border-border bg-muted/30 px-3 py-2 text-sm">
                  <span>
                    {t('filtered')}{' '}
                    <span className="font-medium">
                      {filterTransportName ?? t('filterTransportFallback')}
                    </span>
                  </span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-8 px-2"
                    onClick={() => router.replace('/tools/wartung', { scroll: false })}
                  >
                    <X className="h-4 w-4 mr-1" />
                    {t('removeFilter')}
                  </Button>
                </div>
              )}
              <FaelligkeitDashboardView
                dashboard={dashboard}
                filterTransportId={filterTransportId}
                canAdmin={canWriteWartung}
                onQuittieren={setQuittItem}
                onHistorie={setHistorieItem}
                onEdit={handleEdit}
                onDelete={setDeleteItem}
              />
            </>
          ) : null}

          {canWriteWartung && (
            <BrandFab onClick={handleNew} aria-label={t('create')} />
          )}

      <FaelligkeitFormDialog
        open={formOpen}
        onOpenChange={setFormOpen}
        item={editItem}
        equipment={equipment}
        transports={transports}
        categories={categories}
        mainCategories={mainCategories}
        initialEquipmentId={initialEquipmentId}
        initialEquipmentName={initialEquipmentName}
        initialTransportId={initialTransportId}
        onSaved={() => void refreshDashboard()}
      />

      <FaelligkeitQuittierungDialog
        open={!!quittItem}
        onOpenChange={(o) => !o && setQuittItem(null)}
        item={quittItem}
        onDone={() => void refreshDashboard()}
      />

      <FaelligkeitHistorieList
        open={!!historieItem}
        onOpenChange={(o) => !o && setHistorieItem(null)}
        faelligkeitId={historieItem?.id ?? null}
        faelligkeitName={historieItem?.name ?? ''}
        faelligkeit={historieItem}
        canAdmin={canWriteWartung}
        onChanged={() => void refreshDashboard()}
      />

      <ConfirmDialog
        open={!!deleteItem}
        onOpenChange={(o) => !o && setDeleteItem(null)}
        title={t('confirmDelete.title')}
        description={deleteItem ? t('confirmDelete.description', { name: deleteItem.name }) : ''}
        onConfirm={() => void handleDelete()}
      />
    </PageShell>
  )
}

export default function WartungPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center">
          <BrandSpinner bare />
        </div>
      }
    >
      <WartungPageContent />
    </Suspense>
  )
}
