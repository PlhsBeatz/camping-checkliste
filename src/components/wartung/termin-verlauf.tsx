'use client'

import { apiFehlertext } from '@/lib/api-fehlertext'
import { useCallback, useEffect, useState, type Dispatch, type SetStateAction } from 'react'
import { useTranslations } from 'next-intl'
import type { Faelligkeit, FaelligkeitHistorie, FaelligkeitHistorieInitial } from '@/lib/db/wartung'
import type { FaelligkeitEreignisTyp } from '@/lib/faelligkeit-status'
import type { ApiResponse } from '@/lib/api-types'
import {
  faelligkeitToHistorieInitial,
  getInitialHistorieDatum,
  isHistorieViewPayload,
} from '@/lib/faelligkeit-historie-utils'
import { ZeilenSkeleton } from '@/components/list-skeleton'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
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
import { CalendarDatePicker } from '@/components/ui/calendar-date-picker'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { MoreVertical, Pencil, Trash2 } from 'lucide-react'
import { AbschnittTitel } from './termin-liste'
import { tagMonatJahr } from './termin-format'

/** „quittiert“ gibt es nur noch in alten Einträgen, neu heißt es „Später erinnern“ */
const EREIGNIS_TYPEN: FaelligkeitEreignisTyp[] = ['erledigt', 'quittiert', 'notiz']

function isEreignisTyp(v: string): v is FaelligkeitEreignisTyp {
  return (EREIGNIS_TYPEN as string[]).includes(v)
}

type EditForm = {
  ereignis_typ: FaelligkeitEreignisTyp
  datum: string
  notiz: string
}

function toEditForm(h: FaelligkeitHistorie): EditForm {
  return {
    ereignis_typ: h.ereignis_typ,
    datum: h.datum.slice(0, 10),
    notiz: h.notiz ?? '',
  }
}

/** Womit der Termin angelegt wurde */
function AngelegtZeile({ initial }: { initial: FaelligkeitHistorieInitial }) {
  const t = useTranslations('wartung.historie')
  const datum = getInitialHistorieDatum(initial) ?? initial.angelegt_am
  return (
    <>
      {datum && <p className="font-medium text-brand-heading">{tagMonatJahr(datum)}</p>}
      <p className="text-sm text-muted-foreground">{t('angelegt')}</p>
    </>
  )
}

function HistorieEntryRow({
  h,
  canAdmin,
  isEditing,
  editForm,
  saving,
  openMenuId,
  setOpenMenuId,
  onStartEdit,
  onCancelEdit,
  onSave,
  onDeleteRequest,
  setEditForm,
}: {
  h: FaelligkeitHistorie
  canAdmin: boolean
  isEditing: boolean
  editForm: EditForm | null
  saving: boolean
  openMenuId: string | null
  setOpenMenuId: (id: string | null) => void
  onStartEdit: () => void
  onCancelEdit: () => void
  onSave: () => void
  onDeleteRequest: () => void
  setEditForm: Dispatch<SetStateAction<EditForm | null>>
}) {
  const t = useTranslations('wartung.historie')
  const tCommon = useTranslations('common')
  const showUser =
    (h.ereignis_typ === 'quittiert' || h.ereignis_typ === 'erledigt') && h.user_name

  if (isEditing && editForm) {
    return (
      <div className="space-y-3">
        <div className="space-y-2">
          <Label>{t('ereignisLabel')}</Label>
          <Select
            value={editForm.ereignis_typ}
            onValueChange={(v) =>
              setEditForm((f) => (f ? { ...f, ereignis_typ: v as FaelligkeitEreignisTyp } : f))
            }
          >
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {EREIGNIS_TYPEN.filter((typ) => typ !== 'quittiert' || h.ereignis_typ === 'quittiert').map((typ) => (
                <SelectItem key={typ} value={typ}>
                  {t(`ereignis.${typ}`)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-2">
          <Label>{t('datum')}</Label>
          <CalendarDatePicker
            value={editForm.datum}
            onChange={(ymd) => setEditForm((f) => (f ? { ...f, datum: ymd } : f))}
            dialogTitle={tCommon('pickDate')}
          />
        </div>
        <div className="space-y-2">
          <Label>{t('notiz')}</Label>
          <Textarea
            value={editForm.notiz}
            onChange={(e) => setEditForm((f) => (f ? { ...f, notiz: e.target.value } : f))}
            rows={2}
          />
        </div>
        <div className="flex justify-end gap-2">
          <Button variant="outline" size="sm" onClick={onCancelEdit} disabled={saving}>
            {tCommon('cancel')}
          </Button>
          <Button size="sm" onClick={() => void onSave()} disabled={saving}>
            {tCommon('save')}
          </Button>
        </div>
      </div>
    )
  }

  return (
    <div className="flex gap-2">
      <div className="min-w-0 flex-1">
        <p className="font-medium text-brand-heading">{tagMonatJahr(h.datum)}</p>
        <p className="text-sm text-muted-foreground">
          {[isEreignisTyp(h.ereignis_typ) ? t(`ereignis.${h.ereignis_typ}`) : h.ereignis_typ, showUser && h.user_name]
            .filter(Boolean)
            .join(' · ')}
        </p>
        {h.notiz && <p className="mt-1 whitespace-pre-line break-words text-sm">{h.notiz}</p>}
      </div>
      {canAdmin && (
        <div className="shrink-0" onClick={(e) => e.stopPropagation()}>
          <DropdownMenu
            open={openMenuId === h.id}
            onOpenChange={(o) => setOpenMenuId(o ? h.id : null)}
          >
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="sm" className="h-10 w-10 p-0" aria-label={tCommon('actions')}>
                <MoreVertical className="h-4 w-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem
                onSelect={() => {
                  setOpenMenuId(null)
                  onStartEdit()
                }}
              >
                <Pencil className="h-4 w-4 mr-2" />
                {tCommon('edit')}
              </DropdownMenuItem>
              <DropdownMenuItem
                className="text-destructive"
                onSelect={() => {
                  setOpenMenuId(null)
                  onDeleteRequest()
                }}
              >
                <Trash2 className="h-4 w-4 mr-2" />
                {tCommon('delete')}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      )}
    </div>
  )
}

/** Verlauf eines Termins in der Detailansicht; `stand` lädt ihn nach Änderungen neu */
export function TerminVerlauf({
  termin: faelligkeit,
  stand,
  canAdmin,
  onChanged,
}: {
  termin: Faelligkeit
  stand: number
  canAdmin: boolean
  onChanged: () => void
}) {
  const faelligkeitId = faelligkeit.id
  const t = useTranslations('wartung.historie')
  const tCommon = useTranslations('common')
  const [items, setItems] = useState<FaelligkeitHistorie[]>([])
  const [initial, setInitial] = useState<FaelligkeitHistorieInitial | null>(null)
  const [loading, setLoading] = useState(true)
  const [editId, setEditId] = useState<string | null>(null)
  const [editForm, setEditForm] = useState<EditForm | null>(null)
  const [saving, setSaving] = useState(false)
  const [deleteId, setDeleteId] = useState<string | null>(null)
  const [openMenuId, setOpenMenuId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const loadItems = useCallback(async () => {
    setError(null)
    try {
      const res = await fetch(
        `/api/faelligkeiten/${faelligkeitId}/historie?limit=50&_=${Date.now()}`,
        { cache: 'no-store' }
      )
      const data = (await res.json()) as ApiResponse<unknown>
      if (!res.ok || !data.success) {
        setError(apiFehlertext(data) ?? t('loadFailed'))
        setItems([])
        setInitial(faelligkeitToHistorieInitial(faelligkeit))
        return
      }
      if (isHistorieViewPayload(data.data)) {
        setItems(data.data.entries as FaelligkeitHistorie[])
        setInitial(data.data.initial)
      } else if (Array.isArray(data.data)) {
        setItems(data.data as FaelligkeitHistorie[])
        setInitial(faelligkeitToHistorieInitial(faelligkeit))
      } else {
        setItems([])
        setInitial(faelligkeitToHistorieInitial(faelligkeit))
      }
    } catch {
      setError(t('loadFailed'))
      setItems([])
      setInitial(faelligkeitToHistorieInitial(faelligkeit))
    } finally {
      setLoading(false)
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps -- nach Änderungen lädt `stand` neu
  }, [faelligkeitId, t])

  useEffect(() => {
    setEditId(null)
    setEditForm(null)
    setDeleteId(null)
    setOpenMenuId(null)
    void loadItems()
  }, [stand, loadItems])

  const startEdit = (h: FaelligkeitHistorie) => {
    setEditId(h.id)
    setEditForm(toEditForm(h))
    setError(null)
  }

  const cancelEdit = () => {
    setEditId(null)
    setEditForm(null)
    setError(null)
  }

  const handleSave = async () => {
    if (!editId || !editForm) return
    setSaving(true)
    setError(null)
    try {
      const res = await fetch(`/api/faelligkeiten/${faelligkeitId}/historie/${editId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ereignis_typ: editForm.ereignis_typ,
          datum: editForm.datum,
          notiz: editForm.notiz || null,
        }),
      })
      const data = (await res.json()) as ApiResponse<FaelligkeitHistorie>
      if (!res.ok || !data.success || !data.data) {
        setError(apiFehlertext(data) ?? tCommon('saveFailed'))
        return
      }
      setItems((prev) => prev.map((h) => (h.id === editId ? data.data! : h)))
      cancelEdit()
      onChanged()
    } catch {
      setError(t('saveNetworkError'))
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async () => {
    if (!deleteId) return
    const id = deleteId
    setDeleteId(null)
    setItems((prev) => prev.filter((h) => h.id !== id))
    if (editId === id) cancelEdit()
    try {
      const res = await fetch(`/api/faelligkeiten/${faelligkeitId}/historie/${id}`, {
        method: 'DELETE',
      })
      const data = (await res.json()) as ApiResponse<unknown>
      if (!res.ok || !data.success) {
        setError(apiFehlertext(data) ?? tCommon('deleteFailed'))
        await loadItems()
        return
      }
      onChanged()
    } catch {
      setError(t('deleteNetworkError'))
      await loadItems()
    }
  }

  return (
    <section aria-labelledby="wartung-verlauf">
      <AbschnittTitel id="wartung-verlauf">{t('title')}</AbschnittTitel>
      <div className="rounded-xl border border-subtle bg-card shadow-sm">
        {loading ? (
          <div className="p-4">
            <ZeilenSkeleton rows={2} label={t('title')} />
          </div>
        ) : (
          <ul className="divide-y divide-border">
            {items.map((h) => (
              <li key={h.id} className="px-4 py-3">
                <HistorieEntryRow
                  h={h}
                  canAdmin={canAdmin}
                  isEditing={editId === h.id}
                  editForm={editId === h.id ? editForm : null}
                  saving={saving}
                  openMenuId={openMenuId}
                  setOpenMenuId={setOpenMenuId}
                  onStartEdit={() => startEdit(h)}
                  onCancelEdit={cancelEdit}
                  onSave={() => void handleSave()}
                  onDeleteRequest={() => setDeleteId(h.id)}
                  setEditForm={setEditForm}
                />
              </li>
            ))}
            {initial && (
              <li className="px-4 py-3">
                <AngelegtZeile initial={initial} />
              </li>
            )}
          </ul>
        )}
        {error && <p className="px-4 pb-3 text-sm text-destructive">{error}</p>}
      </div>

      <ConfirmDialog
        open={!!deleteId}
        onOpenChange={(o) => !o && setDeleteId(null)}
        title={t('confirmDelete.title')}
        description={t('confirmDelete.description')}
        onConfirm={() => void handleDelete()}
      />
    </section>
  )
}
