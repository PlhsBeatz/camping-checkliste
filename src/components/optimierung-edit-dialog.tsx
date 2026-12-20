'use client'

import { apiFehlertext } from '@/lib/api-fehlertext'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import {
  Camera,
  Link2,
  Paperclip,
  Plus,
  Trash2,
  Upload,
  X,
} from 'lucide-react'
import type { Optimierung, OptimierungFoto, Vacation } from '@/lib/db/types'
import type { ApiResponse } from '@/lib/api-types'
import { prepareCampingplatzUploadFile } from '@/lib/compress-upload-image'
import {
  computeFaelligAm,
  describeFaelligkeit,
  FAELLIGKEIT_MODI,
} from '@/lib/optimierung-faelligkeit'
import { useToast } from '@/hooks/use-toast'
import { useOptimisticMutation } from '@/hooks/use-optimistic-mutation'
import { isOffline, showQueuedToast } from '@/lib/offline-toast'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Label } from '@/components/ui/label'
import { ResponsiveModal } from '@/components/ui/responsive-modal'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { cn } from '@/lib/utils'
import { PhotoLightbox } from '@/components/photo-lightbox'
import {
  emptyOptimierungForm,
  formFromOptimierung,
  isWorkflowStatus,
  PRIO_ORDER,
  SegmentedButtons,
  showsFaelligkeitFields,
  STATUS_WORKFLOW_ORDER,
  type OptimierungEditForm,
  optimierungFotoSrc,
  useFaelligkeitTexte,
} from '@/components/optimierung-shared'

export type OptimierungCreatePrefill = {
  titel?: string
  links?: string[]
  status?: OptimierungEditForm['status']
}

export function OptimierungEditDialog({
  open,
  onOpenChange,
  isCreate,
  item,
  vacations,
  onSaved,
  onDeleted,
  createPrefill = null,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  isCreate: boolean
  item: Optimierung | null
  vacations: Vacation[]
  onSaved: (opts?: { createdId?: string }) => Promise<void> | void
  onDeleted?: (id: string) => Promise<void> | void
  createPrefill?: OptimierungCreatePrefill | null
}) {
  const t = useTranslations('optimierungen')
  const tEdit = useTranslations('optimierungen.edit')
  const tToast = useTranslations('optimierungen.toast')
  const tc = useTranslations('common')
  const tConfirm = useTranslations('optimierungen.confirm')
  const { hinweisText, modusLabel } = useFaelligkeitTexte()
  const { toast } = useToast()
  const { mutate } = useOptimisticMutation()

  const statusOptions = useMemo(
    () => STATUS_WORKFLOW_ORDER.map((value) => ({ value, label: t(`status.${value}`) })),
    [t]
  )
  const prioOptions = useMemo(
    () => PRIO_ORDER.map((value) => ({ value, label: t(`prio.${value}`) })),
    [t]
  )

  const [form, setForm] = useState<OptimierungEditForm>(emptyOptimierungForm)
  const [saving, setSaving] = useState(false)
  const [editFotos, setEditFotos] = useState<OptimierungFoto[]>([])
  const [pendingFiles, setPendingFiles] = useState<File[]>([])
  const [fotoBusy, setFotoBusy] = useState(false)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [discardOpen, setDiscardOpen] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [discarding, setDiscarding] = useState(false)
  const [lightboxId, setLightboxId] = useState<string | null>(null)
  const galleryInputRef = useRef<HTMLInputElement>(null)
  const cameraInputRef = useRef<HTMLInputElement>(null)

  const pendingPreviewUrls = useMemo(
    () => pendingFiles.map((file) => URL.createObjectURL(file)),
    [pendingFiles]
  )
  useEffect(() => {
    return () => {
      for (const url of pendingPreviewUrls) URL.revokeObjectURL(url)
    }
  }, [pendingPreviewUrls])

  const loadFotos = useCallback(async (optimierungId: string) => {
    try {
      const res = await fetch(`/api/optimierungen/${optimierungId}/fotos`)
      const json = (await res.json()) as ApiResponse<OptimierungFoto[]>
      if (json.success && json.data) setEditFotos(json.data)
      else setEditFotos([])
    } catch {
      setEditFotos([])
    }
  }, [])

  useEffect(() => {
    if (!open) return
    if (isCreate || !item) {
      const base = emptyOptimierungForm()
      if (createPrefill) {
        const links =
          createPrefill.links?.map((u) => u.trim()).filter(Boolean) ?? []
        setForm({
          ...base,
          titel: createPrefill.titel?.trim() || base.titel,
          status: createPrefill.status ?? base.status,
          links: links.length > 0 ? links : [''],
        })
      } else {
        setForm(base)
      }
      setEditFotos([])
      setPendingFiles([])
      return
    }
    setForm(formFromOptimierung(item))
    setPendingFiles([])
    void loadFotos(item.id)
  }, [open, isCreate, item, loadFotos, createPrefill])

  const close = () => {
    onOpenChange(false)
    setEditFotos([])
    setPendingFiles([])
    setLightboxId(null)
  }

  const uploadPendingFiles = async (optimierungId: string, files: File[]) => {
    for (const file of files) {
      const compressed = await prepareCampingplatzUploadFile(file)
      const fd = new FormData()
      fd.append('file', compressed)
      const res = await fetch(`/api/optimierungen/${optimierungId}/fotos`, {
        method: 'POST',
        body: fd,
      })
      if (!res.ok) {
        const json = (await res.json().catch(() => ({}))) as { error?: string }
        throw new Error(apiFehlertext(json) || tToast('uploadFailed'))
      }
    }
  }

  const handleSave = async () => {
    if (saving) return
    if (!isCreate && !item) return
    const titel = form.titel.trim()
    if (!titel) {
      toast({ title: tToast('titleRequired'), variant: 'destructive' })
      return
    }

    const links = form.links.map((u) => u.trim()).filter(Boolean)
    const showFaelligkeit = showsFaelligkeitFields(form.status)
    const faelligkeit_modus = showFaelligkeit ? form.faelligkeit_modus || null : null
    const payload = {
      titel,
      notiz: form.notiz.trim() || null,
      status: form.status,
      prioritaet: form.prioritaet,
      faelligkeit_modus,
      links,
    }

    setSaving(true)
    try {
      let newId: string | null = null
      let queued = false
      if (isCreate) {
        const clientId = crypto.randomUUID()
        const result = await mutate({
          table: 'optimierungen',
          action: 'post',
          key: clientId,
          payload: { ...payload, id: clientId },
        })
        if (!result.ok && !result.queued) {
          toast({
            title: tc('createFailed'),
            description: result.error || tc('unknownError'),
            variant: 'destructive',
          })
          return
        }
        queued = result.queued
        newId = clientId
      } else {
        const id = item!.id
        const result = await mutate({
          table: 'optimierungen',
          action: 'put',
          key: id,
          payload,
        })
        if (!result.ok && !result.queued) {
          toast({
            title: tc('saveFailed'),
            description: result.error || tc('unknownError'),
            variant: 'destructive',
          })
          return
        }
        queued = result.queued
        newId = id
      }

      if (pendingFiles.length > 0 && newId) {
        if (isOffline() || queued) {
          toast({
            title: queued ? tToast('savedOffline') : tToast('savedEntry'),
            description: tToast('fotosOnlineOnly'),
          })
          close()
          await onSaved(isCreate ? { createdId: newId } : undefined)
          return
        }
        try {
          await uploadPendingFiles(newId, pendingFiles)
        } catch (e) {
          console.error(e)
          toast({
            title: tToast('savedUploadFailed'),
            description: e instanceof Error ? e.message : tc('unknownError'),
            variant: 'destructive',
          })
          close()
          await onSaved(isCreate ? { createdId: newId } : undefined)
          return
        }
      }

      close()
      if (!queued) {
        await onSaved(isCreate ? { createdId: newId ?? undefined } : undefined)
        toast({ title: isCreate ? tToast('created') : tc('saved') })
      } else {
        await onSaved(isCreate ? { createdId: newId ?? undefined } : undefined)
        showQueuedToast({
          description: isCreate ? tToast('createQueued') : undefined,
        })
      }
    } catch (e) {
      console.error(e)
      toast({
        title: isCreate ? tc('createFailed') : tc('saveFailed'),
        description: tc('networkError'),
        variant: 'destructive',
      })
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async () => {
    if (!item) return
    setDeleting(true)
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
      setDeleteOpen(false)
      close()
      await onDeleted?.(item.id)
      if (result.queued) showQueuedToast({ description: tToast('deleteQueued') })
      else toast({ title: tc('deleted') })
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

  const handleDiscard = async () => {
    if (!item) return
    setDiscarding(true)
    try {
      const result = await mutate({
        table: 'optimierungen',
        action: 'put',
        key: item.id,
        payload: { status: 'verworfen' },
      })
      if (!result.ok && !result.queued) {
        toast({
          title: tToast('discardFailed'),
          description: result.error || tc('unknownError'),
          variant: 'destructive',
        })
        return
      }
      setDiscardOpen(false)
      close()
      await onSaved()
      if (result.queued) showQueuedToast()
      else toast({ title: tToast('discarded') })
    } catch (e) {
      console.error(e)
      toast({
        title: tToast('discardFailed'),
        description: tc('networkError'),
        variant: 'destructive',
      })
    } finally {
      setDiscarding(false)
    }
  }

  const onPickFiles = async (
    e: React.ChangeEvent<HTMLInputElement>,
    mode: 'gallery' | 'camera'
  ) => {
    const raw = Array.from(e.target.files ?? [])
    e.target.value = ''
    if (raw.length === 0) return

    setFotoBusy(true)
    try {
      const compressed = await Promise.all(raw.map((f) => prepareCampingplatzUploadFile(f)))
      if (isCreate || !item) {
        setPendingFiles((prev) => [...prev, ...compressed])
        return
      }
      await uploadPendingFiles(item.id, compressed)
      await loadFotos(item.id)
      await onSaved()
      toast({
        title: tToast('fotosAdded', { count: compressed.length }),
      })
    } catch (err) {
      console.error(err)
      toast({
        title: tToast('uploadFailed'),
        description: err instanceof Error ? err.message : tc('unknownError'),
        variant: 'destructive',
      })
    } finally {
      setFotoBusy(false)
      void mode
    }
  }

  const deleteFoto = async (fotoId: string) => {
    if (!item) return
    setFotoBusy(true)
    try {
      const res = await fetch(`/api/optimierungen/${item.id}/fotos/${fotoId}`, {
        method: 'DELETE',
      })
      const json = (await res.json()) as ApiResponse<unknown>
      if (!res.ok || !json.success) {
        toast({
          title: tToast('fotoDeleteFailed'),
          description: apiFehlertext(json) || tc('unknownError'),
          variant: 'destructive',
        })
        return
      }
      setEditFotos((prev) => prev.filter((f) => f.id !== fotoId))
      await onSaved()
    } catch (e) {
      console.error(e)
      toast({
        title: tToast('fotoDeleteFailed'),
        description: tc('networkError'),
        variant: 'destructive',
      })
    } finally {
      setFotoBusy(false)
    }
  }

  return (
    <>
      <ResponsiveModal
        open={open}
        onOpenChange={(next) => {
          if (!next) close()
          else onOpenChange(true)
        }}
        title={isCreate ? tEdit('titleCreate') : tEdit('titleEdit')}
      >
        <div className="flex flex-col gap-4">
          <div>
            <Label htmlFor="opt-titel">{tEdit('titel')}</Label>
            <Input
              id="opt-titel"
              className="mt-1"
              value={form.titel}
              onChange={(e) => setForm((f) => ({ ...f, titel: e.target.value }))}
              autoFocus={isCreate}
            />
          </div>
          <div>
            <Label htmlFor="opt-notiz">{tEdit('notiz')}</Label>
            <Textarea
              id="opt-notiz"
              className="mt-1 min-h-[80px]"
              value={form.notiz}
              onChange={(e) => setForm((f) => ({ ...f, notiz: e.target.value }))}
              placeholder={tEdit('optional')}
            />
          </div>
          <div>
            <Label>{tEdit('status')}</Label>
            {!isCreate && !isWorkflowStatus(form.status) ? (
              <p className="mt-1 text-xs text-muted-foreground">
                {tEdit('currentStatus', { status: t(`status.${form.status}`) })}
              </p>
            ) : null}
            <SegmentedButtons
              ariaLabel={tEdit('status')}
              value={isWorkflowStatus(form.status) ? form.status : ''}
              options={statusOptions}
              onChange={(v) => {
                setForm((f) => ({
                  ...f,
                  status: v,
                  ...(v === 'idee' ? { faelligkeit_modus: '' } : {}),
                }))
              }}
            />
          </div>
          <div>
            <Label>{tEdit('prio')}</Label>
            <SegmentedButtons
              ariaLabel={tEdit('prio')}
              value={form.prioritaet}
              options={prioOptions}
              onChange={(v) => setForm((f) => ({ ...f, prioritaet: v }))}
            />
          </div>

          {showsFaelligkeitFields(form.status) ? (
            <div>
              <Label>{tEdit('faelligkeit')}</Label>
              <div className="mt-2 flex flex-wrap gap-2">
                {FAELLIGKEIT_MODI.map((modus) => {
                  const selected = form.faelligkeit_modus === modus
                  return (
                    <button
                      key={modus}
                      type="button"
                      onClick={() =>
                        setForm((f) => ({
                          ...f,
                          faelligkeit_modus: selected ? '' : modus,
                        }))
                      }
                      className={cn(
                        'rounded-full border px-3 py-1.5 text-xs font-medium transition-colors',
                        selected
                          ? 'border-primary bg-primary text-white'
                          : 'border-input bg-background text-muted-foreground hover:text-foreground hover:bg-muted/60'
                      )}
                    >
                      {modusLabel(modus)}
                    </button>
                  )
                })}
              </div>
              {form.faelligkeit_modus ? (
                <p className="mt-2 text-xs text-muted-foreground">
                  {(() => {
                    const modus = form.faelligkeit_modus
                    const bezugYmd =
                      modus === 'saisonstart'
                        ? !isCreate &&
                          item?.faelligkeit_modus === 'saisonstart' &&
                          item.faelligkeit_bezug_am &&
                          form.faelligkeit_modus === item.faelligkeit_modus
                          ? item.faelligkeit_bezug_am
                          : undefined
                        : undefined
                    const faelligAm = computeFaelligAm(modus, vacations, {
                      bezugYmd,
                    })
                    return hinweisText(describeFaelligkeit(modus, faelligAm, vacations))
                  })()}
                </p>
              ) : (
                <p className="mt-2 text-xs text-muted-foreground">
                  {tEdit('faelligkeitHint')}
                </p>
              )}
            </div>
          ) : null}

          <div className="space-y-3">
            <div className="flex items-center gap-2">
              <Label className="mb-0">{tEdit('attachments')}</Label>
              <Paperclip className="h-3.5 w-3.5 text-muted-foreground" aria-hidden />
              <Link2 className="h-3.5 w-3.5 text-muted-foreground" aria-hidden />
            </div>

            <input
              ref={galleryInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp,image/*"
              multiple
              className="hidden"
              onChange={(e) => void onPickFiles(e, 'gallery')}
            />
            <input
              ref={cameraInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              className="hidden"
              onChange={(e) => void onPickFiles(e, 'camera')}
            />

            <div className="grid grid-cols-3 gap-2">
              {editFotos.map((f) => (
                <div
                  key={f.id}
                  className="relative aspect-square overflow-hidden rounded-lg border bg-muted"
                >
                  <button
                    type="button"
                    className="h-full w-full"
                    onClick={() => setLightboxId(f.id)}
                    aria-label={tEdit('fotoZoom')}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={optimierungFotoSrc(f.id)}
                      alt=""
                      className="h-full w-full object-cover"
                    />
                  </button>
                  <button
                    type="button"
                    disabled={fotoBusy || isCreate}
                    onClick={() => void deleteFoto(f.id)}
                    aria-label={tEdit('fotoDelete')}
                    className="absolute right-1 top-1 flex h-6 w-6 items-center justify-center rounded bg-red-600 text-white shadow-sm disabled:opacity-50"
                  >
                    <X className="h-3.5 w-3.5" strokeWidth={2.5} />
                  </button>
                </div>
              ))}
              {pendingFiles.map((file, i) => (
                <div
                  key={`${file.name}-${i}`}
                  className="relative aspect-square overflow-hidden rounded-lg border bg-muted"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={pendingPreviewUrls[i]}
                    alt=""
                    className="h-full w-full object-cover"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setPendingFiles((prev) => prev.filter((_, idx) => idx !== i))
                    }
                    aria-label={tEdit('pendingRemove')}
                    className="absolute right-1 top-1 flex h-6 w-6 items-center justify-center rounded bg-red-600 text-white shadow-sm"
                  >
                    <X className="h-3.5 w-3.5" strokeWidth={2.5} />
                  </button>
                </div>
              ))}
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    disabled={fotoBusy || saving}
                    aria-label={tEdit('fotoAdd')}
                    className={cn(
                      'aspect-square rounded-lg border border-dashed border-input',
                      'bg-muted/30 text-muted-foreground',
                      'flex flex-col items-center justify-center gap-1 px-2',
                      'hover:bg-muted/50 hover:text-foreground transition-colors',
                      'disabled:opacity-50 disabled:pointer-events-none'
                    )}
                  >
                    <Plus className="h-6 w-6" strokeWidth={2} />
                    <span className="text-[10px] font-medium leading-tight text-center">
                      {tEdit('fotoAdd')}
                    </span>
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start">
                  <DropdownMenuItem
                    disabled={fotoBusy || saving}
                    onSelect={() => cameraInputRef.current?.click()}
                  >
                    <Camera className="h-4 w-4 mr-2" />
                    {tEdit('fotoCamera')}
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    disabled={fotoBusy || saving}
                    onSelect={() => galleryInputRef.current?.click()}
                  >
                    <Upload className="h-4 w-4 mr-2" />
                    {tEdit('fotoGallery')}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
            {isCreate ? (
              <p className="text-xs text-muted-foreground">
                {tEdit('fotosAfterCreate')}
              </p>
            ) : null}

            <div className="space-y-1.5 pt-1">
              {form.links.map((link, idx) => (
                <div key={idx} className="flex items-center gap-1.5">
                  <Input
                    value={link}
                    onChange={(e) =>
                      setForm((f) => {
                        const next = [...f.links]
                        next[idx] = e.target.value
                        return { ...f, links: next }
                      })
                    }
                    placeholder={tEdit('linkPlaceholder')}
                    className="h-9"
                  />
                  <button
                    type="button"
                    aria-label={tEdit('linkRemove')}
                    onClick={() =>
                      setForm((f) => {
                        const next = f.links.filter((_, i) => i !== idx)
                        return { ...f, links: next.length > 0 ? next : [''] }
                      })
                    }
                    className="shrink-0 rounded-md p-2 text-muted-foreground hover:text-foreground hover:bg-muted/60 transition-colors"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              ))}
              <button
                type="button"
                onClick={() => setForm((f) => ({ ...f, links: [...f.links, ''] }))}
                className="inline-flex items-center gap-1 pt-0.5 text-xs text-muted-foreground hover:text-foreground transition-colors"
              >
                <Plus className="h-3.5 w-3.5" />
                {tEdit('linkAdd')}
              </button>
            </div>
          </div>

          <div className="flex items-center gap-2 pt-2">
            {!isCreate && item ? (
              <>
                {item.status !== 'verworfen' ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="shrink-0"
                    onClick={() => setDiscardOpen(true)}
                    disabled={saving || discarding}
                  >
                    {t('actions.discard')}
                  </Button>
                ) : null}
                <Button
                  type="button"
                  variant="destructive"
                  size="icon"
                  className="h-9 w-9 shrink-0"
                  onClick={() => setDeleteOpen(true)}
                  disabled={saving}
                  aria-label={tc('delete')}
                  title={tc('delete')}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </>
            ) : null}
            <div className="ml-auto flex min-w-0 gap-2">
              <Button type="button" variant="outline" size="sm" onClick={close} disabled={saving}>
                {tc('cancel')}
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={() => void handleSave()}
                disabled={saving || fotoBusy}
              >
                {saving ? tc('saving') : isCreate ? tc('create') : tc('save')}
              </Button>
            </div>
          </div>
        </div>
      </ResponsiveModal>

      <PhotoLightbox
        fotos={editFotos}
        openId={lightboxId}
        onOpenIdChange={setLightboxId}
        imageSrc={optimierungFotoSrc}
      />

      <ConfirmDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        title={tConfirm('deleteTitle')}
        description={
          item
            ? tConfirm('deleteDescription', { titel: item.titel })
            : tConfirm('deleteDescriptionFallback')
        }
        confirmLabel={tc('delete')}
        onConfirm={handleDelete}
        isLoading={deleting}
      />

      <ConfirmDialog
        open={discardOpen}
        onOpenChange={setDiscardOpen}
        title={tConfirm('discardTitle')}
        description={
          item
            ? tConfirm('discardDescription', { titel: item.titel })
            : tConfirm('discardDescriptionFallback')
        }
        confirmLabel={t('actions.discard')}
        variant="default"
        onConfirm={handleDiscard}
        isLoading={discarding}
      />
    </>
  )
}
