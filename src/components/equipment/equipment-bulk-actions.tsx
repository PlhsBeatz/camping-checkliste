'use client'

import { useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { BulkPackingDeleteDialog } from '@/components/bulk-packing-delete-dialog'
import { BulkSelectionBar } from '@/components/bulk-selection-bar'
import type { CategoryWithMainTitle } from '@/components/category-select-grouped'
import { BulkEquipmentEditModal } from '@/components/equipment/bulk-equipment-edit-modal'
import { EquipmentFaelligkeitDispositionDialog } from '@/components/equipment/equipment-faelligkeit-disposition-dialog'
import { meldeErfolg } from '@/lib/meldung'
import type { BulkSelection } from '@/hooks/use-bulk-selection'
import { useOptimisticMutation, type MutationResult } from '@/hooks/use-optimistic-mutation'
import { apiFehlertext } from '@/lib/api-fehlertext'
import { fetchApiData } from '@/lib/api-query'
import { todayInAppTimezone } from '@/lib/app-timezone'
import { applyBulkEquipmentPatch, inTeile, type BulkEquipmentPatch } from '@/lib/bulk-equipment'
import type { EquipmentItem, MainCategory, Tag, TransportVehicle } from '@/lib/db/types'
import type { Faelligkeit } from '@/lib/db/wartung'
import { isAusgemustertStatus, type MitreisendenZeile, type TagGroupForEquipment } from '@/lib/equipment-form'
import { enqueueSync, processSyncQueue } from '@/lib/offline-sync'
import { meldeOffline } from '@/lib/offline-toast'

interface EquipmentBulkActionsProps {
  selection: BulkSelection
  /** Ganze Ausrüstung */
  equipmentItems: EquipmentItem[]
  /** Nach Suche und Filter sichtbare Gegenstände – nur diese werden geändert oder gelöscht */
  filteredItems: EquipmentItem[]
  categories: CategoryWithMainTitle[]
  mainCategories: MainCategory[]
  transportVehicles: TransportVehicle[]
  tags: Tag[]
  tagGroups: TagGroupForEquipment[]
  mitreisende: MitreisendenZeile[]
  /** Gegenstände mit offenen Fälligkeiten */
  hatFaelligkeit: (equipmentId: string) => boolean
  /** Liste in Anzeige und Offline-Cache ersetzen */
  onItemsChange: (items: EquipmentItem[]) => Promise<void>
  /** Stand vom Server holen */
  onRefresh: () => Promise<void>
}

interface Anfrage {
  table: 'equipment-items-batch-update' | 'equipment-items-batch-delete' | 'equipment-items-batch-restore'
  action: 'patch' | 'post'
  payload: unknown
}

/** Leiste, Dialoge und Speichern der Mehrfachauswahl in der Ausrüstung (Vorbild: Packliste) */
export function EquipmentBulkActions({
  selection,
  equipmentItems,
  filteredItems,
  categories,
  mainCategories,
  transportVehicles,
  tags,
  tagGroups,
  mitreisende,
  hatFaelligkeit,
  onItemsChange,
  onRefresh,
}: EquipmentBulkActionsProps) {
  const t = useTranslations('ausruestung.auswahl')
  const tc = useTranslations('common')
  const { mutate } = useOptimisticMutation()
  const [editOpen, setEditOpen] = useState(false)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [isBusy, setIsBusy] = useState(false)
  const [wartung, setWartung] = useState<{ patch: BulkEquipmentPatch; items: Faelligkeit[]; count: number } | null>(null)
  /** Aktueller Stand für „Rückgängig“, das erst Sekunden später läuft */
  const itemsRef = useRef(equipmentItems)
  itemsRef.current = equipmentItems

  const ausgewaehlt = filteredItems.filter((i) => selection.ids.has(i.id))
  const ausgeblendet = equipmentItems.filter((i) => selection.ids.has(i.id)).length - ausgewaehlt.length

  const sende = async (anfrage: Anfrage) => {
    let data: { updated?: number; failed?: number } | undefined
    const result: MutationResult = await mutate({
      ...anfrage,
      key: crypto.randomUUID(),
      send: async () => {
        const res = await fetch(`/api/equipment-items/${anfrage.table.replace('equipment-items-', '')}`, {
          method: anfrage.action === 'patch' ? 'PATCH' : 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(anfrage.payload),
        })
        const json = (await res.json().catch(() => null)) as { success?: boolean; data?: typeof data } | null
        data = json?.data
        return { ok: res.ok && !!json?.success, status: res.status, error: apiFehlertext(json) }
      },
    })
    return { ...result, data }
  }

  const meldeFehler = async (text: string, detail?: string) => {
    // Ein Teil kann schon gespeichert sein – die Anzeige folgt dem Server
    await onRefresh().catch(() => undefined)
    alert(detail ? tc('withDetail', { message: text, detail }) : text)
  }

  const speichern = async (patch: BulkEquipmentPatch, wartungDisposition?: 'keep' | 'archive') => {
    const ids = ausgewaehlt.map((i) => i.id)
    if (ids.length === 0) return
    setIsBusy(true)
    try {
      let inWarteschlange = false
      let geaendert = 0
      let fehlend = 0
      for (const itemIds of inTeile(ids)) {
        const r = await sende({
          table: 'equipment-items-batch-update',
          action: 'patch',
          payload: { itemIds, patch, wartung_disposition: wartungDisposition },
        })
        if (!r.ok && !r.queued) {
          await meldeFehler(t('editFailed'), r.error)
          return
        }
        inWarteschlange ||= r.queued
        geaendert += r.data?.updated ?? itemIds.length
        fehlend += r.data?.failed ?? 0
      }
      if (inWarteschlange) {
        const betroffen = new Set(ids)
        const stammdaten = { categories, transportVehicles, tags, heute: todayInAppTimezone() }
        await onItemsChange(
          itemsRef.current.map((i) => (betroffen.has(i.id) ? applyBulkEquipmentPatch(i, patch, stammdaten) : i))
        )
        meldeOffline(t('editDone', { count: betroffen.size }))
      } else {
        await onRefresh().catch(() => undefined)
        meldeErfolg(
          fehlend > 0
            ? t('editPartly', { updated: geaendert, failed: fehlend })
            : t('editDone', { count: geaendert })
        )
      }
      setEditOpen(false)
      setWartung(null)
      selection.stop()
    } finally {
      setIsBusy(false)
    }
  }

  /** Beim Ausmustern offene Fälligkeiten klären – wie beim einzelnen Gegenstand */
  const bestaetigeBearbeiten = async (patch: BulkEquipmentPatch) => {
    if (patch.status && isAusgemustertStatus(patch.status)) {
      const betroffen = new Set(
        ausgewaehlt.filter((i) => !isAusgemustertStatus(i.status) && hatFaelligkeit(i.id)).map((i) => i.id)
      )
      if (betroffen.size > 0) {
        setIsBusy(true)
        const offen = await fetchApiData<Faelligkeit[]>('/api/faelligkeiten')
          .then((liste) => liste.filter((f) => f.equipment_id && betroffen.has(f.equipment_id)))
          .catch(() => [] as Faelligkeit[])
        setIsBusy(false)
        if (offen.length > 0) {
          setEditOpen(false)
          setWartung({ patch, items: offen, count: new Set(offen.map((f) => f.equipment_id)).size })
          return
        }
      }
    }
    await speichern(patch)
  }

  const rueckgaengig = async (geloescht: EquipmentItem[], loeschungIds: string[], warInWarteschlange: boolean) => {
    const zurueckInAnzeige = () => {
      const vorhanden = new Set(itemsRef.current.map((i) => i.id))
      return onItemsChange([...itemsRef.current, ...geloescht.filter((i) => !vorhanden.has(i.id))])
    }
    if (warInWarteschlange) {
      // Die Löschung wartet noch: hinten anstellen, sonst käme das Wiederherstellen vor dem Löschen an
      for (const loeschungId of loeschungIds) {
        await enqueueSync('equipment-items-batch-restore', 'post', loeschungId, { loeschungId })
      }
      await zurueckInAnzeige()
      if (navigator.onLine) void processSyncQueue()
      return
    }
    let inWarteschlange = false
    for (const loeschungId of loeschungIds) {
      const r = await sende({ table: 'equipment-items-batch-restore', action: 'post', payload: { loeschungId } })
      if (!r.ok && !r.queued) {
        await meldeFehler(t('restoreFailed'), r.error)
        return
      }
      inWarteschlange ||= r.queued
    }
    if (inWarteschlange) {
      await zurueckInAnzeige()
      meldeOffline(t('restoreDone', { count: geloescht.length }))
      return
    }
    await onRefresh().catch(() => undefined)
    meldeErfolg(t('restoreDone', { count: geloescht.length }))
  }

  const loeschen = async () => {
    const geloescht = ausgewaehlt
    if (geloescht.length === 0) return
    setIsBusy(true)
    try {
      const loeschungIds: string[] = []
      let inWarteschlange = false
      for (const itemIds of inTeile(geloescht.map((i) => i.id))) {
        const loeschungId = crypto.randomUUID()
        const r = await sende({
          table: 'equipment-items-batch-delete',
          action: 'post',
          payload: { itemIds, loeschungId },
        })
        if (!r.ok && !r.queued) {
          await meldeFehler(t('deleteFailed'), r.error)
          return
        }
        loeschungIds.push(loeschungId)
        inWarteschlange ||= r.queued
      }
      setDeleteOpen(false)
      const weg = new Set(geloescht.map((i) => i.id))
      await onItemsChange(itemsRef.current.filter((i) => !weg.has(i.id)))
      selection.stop()
      meldeErfolg(t('deleteDone', { count: geloescht.length }), {
        symbol: 'geloescht',
        onUndo: () => void rueckgaengig(geloescht, loeschungIds, inWarteschlange),
      })
    } finally {
      setIsBusy(false)
    }
  }

  return (
    <>
      {selection.active && (
        <BulkSelectionBar
          count={ausgewaehlt.length}
          hiddenCount={ausgeblendet}
          onCancel={selection.stop}
          onEdit={() => setEditOpen(true)}
          onDelete={() => setDeleteOpen(true)}
        />
      )}

      <BulkEquipmentEditModal
        open={editOpen}
        onOpenChange={setEditOpen}
        items={ausgewaehlt}
        categories={categories}
        mainCategories={mainCategories}
        transportVehicles={transportVehicles}
        tagGroups={tagGroups}
        mitreisende={mitreisende}
        onConfirm={(patch) => void bestaetigeBearbeiten(patch)}
        isSaving={isBusy}
      />

      <BulkPackingDeleteDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        itemNames={ausgewaehlt.map((i) => i.was)}
        semantics="equipment"
        onConfirm={loeschen}
        isLoading={isBusy}
      />

      <EquipmentFaelligkeitDispositionDialog
        open={!!wartung}
        onOpenChange={(open) => !open && setWartung(null)}
        mode="retire"
        items={wartung?.items ?? []}
        sourceCount={wartung?.count ?? 0}
        isLoading={isBusy}
        onConfirm={(disposition) => {
          if (wartung && (disposition === 'keep' || disposition === 'archive')) {
            void speichern(wartung.patch, disposition)
          }
        }}
      />

    </>
  )
}
