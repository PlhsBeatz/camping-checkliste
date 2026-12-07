'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { useTranslations } from 'next-intl'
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
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { ListTile } from '@/components/list-tile'
import { ResponsiveModal } from '@/components/ui/responsive-modal'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { BrandEmptyState } from '@/components/brand-empty-state'
import {
  EMPTY_ILLUSTRATION_CLASS,
  GearEmptyIllustration,
} from '@/components/brand-empty-illustrations'
import type { EquipmentItem } from '@/lib/db/types'
import type { VerbrauchMedium } from '@/lib/db/verbrauch'
import type { ApiResponse } from '@/lib/api-types'
import type { VerbrauchMediumAusruestungLink } from '@/lib/db/verbrauch'
import {
  VERBRAUCH_MEDIEN_KATALOG,
  type VerbrauchMessmodus,
} from '@/lib/verbrauch-medien-katalog'
import {
  Fuel,
  MoreVertical,
  Pencil,
  Power,
  PowerOff,
  Trash2,
  X,
} from 'lucide-react'
import { compareText } from '@/lib/i18n/format'

function parseOptionalNumber(raw: string): number | null {
  const t = raw.trim()
  if (!t) return null
  const n = Number(t.replace(',', '.'))
  return Number.isFinite(n) ? n : null
}

/** Kurzbeschreibung „l · Tank/Flasche · ρ … kg/l“ (übersetzt) */
function useMediumSummary() {
  const t = useTranslations('verbrauchMedien')
  return useCallback(
    (m: {
      einheit: string
      messmodus: VerbrauchMessmodus
      dichte_kg_pro_l?: number | null
      leergewicht_kg?: number | null
    }): string => {
      const parts = [m.einheit, t(`messmodus.${m.messmodus}`)]
      if (m.dichte_kg_pro_l != null) parts.push(t('summaryDichte', { dichte: m.dichte_kg_pro_l }))
      if (m.leergewicht_kg != null) parts.push(t('summaryLeergewicht', { kg: m.leergewicht_kg }))
      return parts.join(t('summarySeparator'))
    },
    [t]
  )
}

/** Wie bei Alternativen: Namenssuche; leer → Vorschläge zum Medium-Namen/Schlüssel. */
function equipmentHitsForMedium(
  medium: VerbrauchMedium,
  equipment: EquipmentItem[],
  linkedIds: Set<string>,
  query: string
): { mode: 'suggest' | 'search'; items: EquipmentItem[] } {
  const available = equipment.filter(
    (e) => !linkedIds.has(e.id) && e.status !== 'Ausgemustert'
  )
  const q = query.trim().toLowerCase()
  if (q.length >= 1) {
    return {
      mode: 'search',
      items: available.filter((e) => e.was.toLowerCase().includes(q)).slice(0, 8),
    }
  }
  const needles = [medium.name, medium.schluessel]
    .map((s) => s.trim().toLowerCase())
    .filter((s) => s.length >= 2)
  if (needles.length === 0) return { mode: 'suggest', items: [] }
  const scored = available
    .map((e) => {
      const was = e.was.toLowerCase()
      let score = 0
      for (const n of needles) {
        if (was === n) score = Math.max(score, 100)
        else if (was.startsWith(n)) score = Math.max(score, 80)
        else if (was.includes(n)) score = Math.max(score, 60)
        else if (n.includes(was) && was.length >= 3) score = Math.max(score, 40)
      }
      return { e, score }
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || compareText(a.e.was, b.e.was))
  return { mode: 'suggest', items: scored.slice(0, 8).map((x) => x.e) }
}

function MediumRow({
  medium,
  links,
  menuOpenId,
  setMenuOpenId,
  onEdit,
  onToggleActive,
  onDelete,
}: {
  medium: VerbrauchMedium
  links: VerbrauchMediumAusruestungLink[]
  menuOpenId: string | null
  setMenuOpenId: (id: string | null) => void
  onEdit: () => void
  onToggleActive: () => void
  onDelete: () => void
}) {
  const t = useTranslations('verbrauchMedien')
  const tc = useTranslations('common')
  const tCommon = useTranslations('common')
  const formatMediumSummary = useMediumSummary()
  return (
    <ListTile
      className={`flex items-start justify-between gap-2 ${
        medium.ist_aktiv ? '' : 'opacity-75'
      }`}
    >
      <div className="flex min-w-0 flex-1 items-start gap-3">
        <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-muted">
          <Fuel className="h-4 w-4 text-muted-foreground" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="font-medium text-brand-heading">{medium.name}</p>
          <p className="mt-1 text-xs text-muted-foreground">{formatMediumSummary(medium)}</p>
          {links.length > 0 ? (
            <p className="mt-1 text-xs text-muted-foreground/80 line-clamp-2">
              {t('ausruestungList', {
                liste: links
                  .map((l) =>
                    l.status === 'Fest Installiert' ? t('linkFest', { was: l.was }) : l.was
                  )
                  .join(', '),
              })}
            </p>
          ) : (
            <p className="mt-1 text-xs text-muted-foreground/70">{t('keineAusruestung')}</p>
          )}
          {!medium.ist_aktiv && (
            <p className="mt-1 text-xs text-muted-foreground">{t('deaktiviert')}</p>
          )}
        </div>
      </div>
      <DropdownMenu
        open={menuOpenId === medium.id}
        onOpenChange={(o) => setMenuOpenId(o ? medium.id : null)}
      >
        <DropdownMenuTrigger asChild>
          <Button aria-label={tCommon('moreActions')} variant="ghost" size="sm" className="h-8 w-8 p-0 shrink-0">
            <MoreVertical className="h-4 w-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem
            onSelect={() => {
              setMenuOpenId(null)
              onEdit()
            }}
          >
            <Pencil className="h-4 w-4 mr-2" />
            {tCommon('edit')}
          </DropdownMenuItem>
          <DropdownMenuItem
            onSelect={() => {
              setMenuOpenId(null)
              onToggleActive()
            }}
          >
            {medium.ist_aktiv ? (
              <>
                <PowerOff className="h-4 w-4 mr-2" />
                {tc('disable')}
              </>
            ) : (
              <>
                <Power className="h-4 w-4 mr-2" />
                {tc('enable')}
              </>
            )}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            className="text-destructive"
            onSelect={() => {
              setMenuOpenId(null)
              onDelete()
            }}
          >
            <Trash2 className="h-4 w-4 mr-2" />
            {tCommon('delete')}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </ListTile>
  )
}

function AusruestungEditor({
  medium,
  equipment,
  links,
  saving,
  onAdd,
  onRemove,
}: {
  medium: VerbrauchMedium
  equipment: EquipmentItem[]
  links: VerbrauchMediumAusruestungLink[]
  saving: boolean
  onAdd: (equipmentId: string) => void
  onRemove: (equipmentId: string) => void
}) {
  const t = useTranslations('verbrauchMedien.ausruestung')
  const tMedien = useTranslations('verbrauchMedien')
  const tCommon = useTranslations('common')
  const [query, setQuery] = useState('')
  const linkedIds = useMemo(() => new Set(links.map((l) => l.equipment_id)), [links])
  const hits = equipmentHitsForMedium(medium, equipment, linkedIds, query)
  const showSuggest = links.length === 0 && hits.mode === 'suggest' && hits.items.length > 0
  const showSearchHits = hits.mode === 'search' && hits.items.length > 0

  return (
    <div className="space-y-3 rounded-xl border border-subtle bg-muted/30 p-3">
      <div className="space-y-1">
        <Label htmlFor="eq-search-edit">{t('label')}</Label>
        <p className="text-xs text-muted-foreground">{t('hint')}</p>
      </div>
      {links.length > 0 && (
        <ul className="flex flex-wrap gap-1.5">
          {links.map((l) => (
            <li
              key={l.equipment_id}
              className="inline-flex items-center gap-1 rounded-md border bg-muted/40 px-2 py-0.5 text-xs"
            >
              <span>
                {l.was}
                {l.status === 'Fest Installiert' ? tMedien('chipFest') : ''}
              </span>
              <button
                type="button"
                className="text-muted-foreground hover:text-destructive"
                disabled={saving}
                aria-label={tCommon('remove')}
                onClick={() => onRemove(l.equipment_id)}
              >
                <X className="h-3 w-3" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {showSuggest && (
        <div className="space-y-1">
          <p className="text-xs text-muted-foreground">{t('vorschlaege')}</p>
          <ul className="max-h-32 overflow-y-auto rounded-md border bg-card divide-y">
            {hits.items.map((e) => (
              <li key={e.id}>
                <button
                  type="button"
                  disabled={saving}
                  className="w-full text-left px-2 py-1.5 text-xs hover:bg-muted disabled:opacity-50"
                  onClick={() => {
                    onAdd(e.id)
                    setQuery('')
                  }}
                >
                  {e.was}
                  {e.status === 'Fest Installiert' ? tMedien('chipFest') : ''}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      <Input
        id="eq-search-edit"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder={t('searchPlaceholder')}
        className="h-8 text-sm"
        disabled={saving || equipment.length === 0}
      />
      {showSearchHits && (
        <ul className="max-h-32 overflow-y-auto rounded-md border bg-card divide-y">
          {hits.items.map((e) => (
            <li key={e.id}>
              <button
                type="button"
                disabled={saving}
                className="w-full text-left px-2 py-1.5 text-xs hover:bg-muted disabled:opacity-50"
                onClick={() => {
                  onAdd(e.id)
                  setQuery('')
                }}
              >
                {e.was}
                {e.status === 'Fest Installiert' ? tMedien('chipFest') : ''}
              </button>
            </li>
          ))}
        </ul>
      )}
      {hits.mode === 'search' && query.trim() && hits.items.length === 0 && (
        <p className="text-xs text-muted-foreground">{t('keinTreffer')}</p>
      )}
      {equipment.length === 0 && (
        <p className="text-xs text-muted-foreground">{t('keineVorhanden')}</p>
      )}
    </div>
  )
}

export function VerbrauchMedienManager({
  medien,
  onRefresh,
  openCatalogTrigger,
  onOpenCatalogConsumed,
  openCreateTrigger,
  onOpenCreateConsumed,
}: {
  medien: VerbrauchMedium[]
  onRefresh: () => void
  openCatalogTrigger?: boolean
  onOpenCatalogConsumed?: () => void
  openCreateTrigger?: boolean
  onOpenCreateConsumed?: () => void
}) {
  const t = useTranslations('verbrauchMedien')
  const tc = useTranslations('common')
  const tCommon = useTranslations('common')
  const formatMediumSummary = useMediumSummary()
  const [saving, setSaving] = useState(false)
  const [customName, setCustomName] = useState('')
  const [customEinheit, setCustomEinheit] = useState('l')
  const [customModus, setCustomModus] = useState<VerbrauchMessmodus>('abnahme')
  const [customDichte, setCustomDichte] = useState('')
  const [customLeer, setCustomLeer] = useState('')
  const [deleteId, setDeleteId] = useState<string | null>(null)
  const [editItem, setEditItem] = useState<VerbrauchMedium | null>(null)
  const [editDichte, setEditDichte] = useState('')
  const [editLeer, setEditLeer] = useState('')
  const [catalogOpen, setCatalogOpen] = useState(false)
  const [createOpen, setCreateOpen] = useState(false)
  const [menuOpenId, setMenuOpenId] = useState<string | null>(null)
  const [equipment, setEquipment] = useState<EquipmentItem[]>([])
  const [linksByMedium, setLinksByMedium] = useState<
    Record<string, VerbrauchMediumAusruestungLink[]>
  >({})

  const configuredKeys = useMemo(() => new Set(medien.map((m) => m.schluessel)), [medien])

  const availablePresets = VERBRAUCH_MEDIEN_KATALOG.filter(
    (k) => !configuredKeys.has(k.schluessel)
  )

  const mediumIdsKey = medien.map((m) => m.id).join(',')

  useEffect(() => {
    if (medien.length === 0) {
      setLinksByMedium({})
      return
    }

    let cancelled = false
    ;(async () => {
      try {
        const [eqRes, linksRes] = await Promise.all([
          fetch('/api/equipment-items'),
          fetch('/api/verbrauch-medien/ausruestung'),
        ])
        if (cancelled) return
        const eqData = (await eqRes.json()) as ApiResponse<EquipmentItem[]>
        if (eqData.success && eqData.data) setEquipment(eqData.data)

        const linksData = (await linksRes.json()) as ApiResponse<
          VerbrauchMediumAusruestungLink[]
        >
        const next: Record<string, VerbrauchMediumAusruestungLink[]> = {}
        for (const m of medien) next[m.id] = []
        if (linksData.success && linksData.data) {
          for (const link of linksData.data) {
            const list = next[link.medium_id] ?? (next[link.medium_id] = [])
            list.push(link)
          }
        }
        setLinksByMedium(next)
      } catch (e) {
        console.error('Failed to load Ausrüstung-Links:', e)
      }
    })()

    return () => {
      cancelled = true
    }
  }, [mediumIdsKey, medien])

  useEffect(() => {
    if (!editItem) return
    if (!medien.some((m) => m.id === editItem.id)) {
      setEditItem(null)
    }
  }, [medien, editItem])

  useEffect(() => {
    if (!openCatalogTrigger) return
    setCatalogOpen(true)
    onOpenCatalogConsumed?.()
  }, [openCatalogTrigger, onOpenCatalogConsumed])

  useEffect(() => {
    if (!openCreateTrigger) return
    setCreateOpen(true)
    onOpenCreateConsumed?.()
  }, [openCreateTrigger, onOpenCreateConsumed])

  useEffect(() => {
    if (catalogOpen && availablePresets.length === 0) {
      setCatalogOpen(false)
    }
  }, [catalogOpen, availablePresets.length])

  const openEdit = (m: VerbrauchMedium) => {
    setEditDichte(m.dichte_kg_pro_l != null ? String(m.dichte_kg_pro_l) : '')
    setEditLeer(m.leergewicht_kg != null ? String(m.leergewicht_kg) : '')
    setEditItem(m)
  }

  const activatePreset = async (schluessel: string) => {
    setSaving(true)
    try {
      const res = await fetch('/api/verbrauch-medien', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ schluessel }),
      })
      if (res.ok) onRefresh()
    } finally {
      setSaving(false)
    }
  }

  const setActive = async (id: string, ist_aktiv: boolean) => {
    setSaving(true)
    try {
      const res = await fetch(`/api/verbrauch-medien/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ist_aktiv }),
      })
      if (res.ok) onRefresh()
    } finally {
      setSaving(false)
    }
  }

  const saveEdit = async () => {
    if (!editItem) return
    const isLiter = editItem.einheit.trim().toLowerCase() === 'l'
    if (!isLiter) {
      setEditItem(null)
      return
    }
    setSaving(true)
    try {
      const res = await fetch(`/api/verbrauch-medien/${editItem.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          dichte_kg_pro_l: parseOptionalNumber(editDichte),
          leergewicht_kg: parseOptionalNumber(editLeer),
        }),
      })
      if (res.ok) {
        setEditItem(null)
        onRefresh()
      }
    } finally {
      setSaving(false)
    }
  }

  const saveAusruestung = async (mediumId: string, equipmentIds: string[]) => {
    setSaving(true)
    try {
      const res = await fetch(`/api/verbrauch-medien/${mediumId}/ausruestung`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ equipment_ids: equipmentIds }),
      })
      const data = (await res.json()) as ApiResponse<VerbrauchMediumAusruestungLink[]>
      if (data.success && data.data) {
        setLinksByMedium((prev) => ({ ...prev, [mediumId]: data.data! }))
      }
    } finally {
      setSaving(false)
    }
  }

  const addLink = async (mediumId: string, equipmentId: string) => {
    if (!equipmentId) return
    const current = linksByMedium[mediumId] ?? []
    if (current.some((l) => l.equipment_id === equipmentId)) return
    await saveAusruestung(mediumId, [
      ...current.map((l) => l.equipment_id),
      equipmentId,
    ])
  }

  const removeLink = async (mediumId: string, equipmentId: string) => {
    const current = linksByMedium[mediumId] ?? []
    await saveAusruestung(
      mediumId,
      current.filter((l) => l.equipment_id !== equipmentId).map((l) => l.equipment_id)
    )
  }

  const resetCustomForm = () => {
    setCustomName('')
    setCustomEinheit('l')
    setCustomModus('abnahme')
    setCustomDichte('')
    setCustomLeer('')
  }

  const createCustom = async () => {
    if (!customName.trim()) return
    setSaving(true)
    try {
      const res = await fetch('/api/verbrauch-medien', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: customName.trim(),
          einheit: customEinheit.trim() || 'l',
          messmodus: customModus,
          dichte_kg_pro_l: parseOptionalNumber(customDichte),
          leergewicht_kg: parseOptionalNumber(customLeer),
        }),
      })
      if (res.ok) {
        resetCustomForm()
        setCreateOpen(false)
        onRefresh()
      }
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async () => {
    if (!deleteId) return
    setSaving(true)
    try {
      const res = await fetch(`/api/verbrauch-medien/${deleteId}`, { method: 'DELETE' })
      if (res.ok) {
        setDeleteId(null)
        onRefresh()
      }
    } finally {
      setSaving(false)
    }
  }

  const active = medien.filter((m) => m.ist_aktiv)
  const inactive = medien.filter((m) => !m.ist_aktiv)
  const showCustomDichte = customEinheit.trim().toLowerCase() === 'l'
  const editIsLiter = editItem?.einheit.trim().toLowerCase() === 'l'

  return (
    <>
      <p className="text-sm text-muted-foreground max-w-2xl mb-4">
        {t('intro')}
      </p>

      {medien.length === 0 ? (
        <BrandEmptyState
          className="min-h-[40vh]"
          illustration={<GearEmptyIllustration className={EMPTY_ILLUSTRATION_CLASS} />}
          title={t('emptyTitle')}
          description={t('emptyDescription')}
        />
      ) : (
        <div className="space-y-6">
          <section className="space-y-2">
            <h3 className="text-sm font-medium text-muted-foreground">{t('sectionAktiv')}</h3>
            {active.length === 0 ? (
              <p className="text-sm text-muted-foreground px-1">{t('keineAktiv')}</p>
            ) : (
              <div className="space-y-2">
                {active.map((m) => (
                  <MediumRow
                    key={m.id}
                    medium={m}
                    links={linksByMedium[m.id] ?? []}
                    menuOpenId={menuOpenId}
                    setMenuOpenId={setMenuOpenId}
                    onEdit={() => openEdit(m)}
                    onToggleActive={() => void setActive(m.id, false)}
                    onDelete={() => setDeleteId(m.id)}
                  />
                ))}
              </div>
            )}
          </section>

          {inactive.length > 0 && (
            <section className="space-y-2">
              <h3 className="text-sm font-medium text-muted-foreground">{t('sectionDeaktiviert')}</h3>
              <div className="space-y-2">
                {inactive.map((m) => (
                  <MediumRow
                    key={m.id}
                    medium={m}
                    links={linksByMedium[m.id] ?? []}
                    menuOpenId={menuOpenId}
                    setMenuOpenId={setMenuOpenId}
                    onEdit={() => openEdit(m)}
                    onToggleActive={() => void setActive(m.id, true)}
                    onDelete={() => setDeleteId(m.id)}
                  />
                ))}
              </div>
            </section>
          )}
        </div>
      )}

      <ResponsiveModal
        open={catalogOpen}
        onOpenChange={setCatalogOpen}
        title={t('katalog.title')}
        description={t('katalog.description')}
      >
        {availablePresets.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('katalog.leer')}</p>
        ) : (
          <ul className="space-y-2 max-h-[60vh] overflow-y-auto">
            {availablePresets.map((p) => (
              <li key={p.schluessel}>
                <button
                  type="button"
                  disabled={saving}
                  className="w-full rounded-xl border border-subtle bg-card px-4 py-3 text-left shadow-sm hover:bg-muted/40 disabled:opacity-50 transition-colors"
                  onClick={() => void activatePreset(p.schluessel)}
                >
                  <p className="font-medium text-brand-heading">{p.name}</p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {formatMediumSummary({
                      einheit: p.einheit,
                      messmodus: p.messmodus,
                      dichte_kg_pro_l: p.dichte_kg_pro_l,
                    })}
                  </p>
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className="flex justify-end pt-4">
          <Button variant="outline" onClick={() => setCatalogOpen(false)}>
            {tCommon('close')}
          </Button>
        </div>
      </ResponsiveModal>

      <ResponsiveModal
        open={createOpen}
        onOpenChange={(open) => {
          setCreateOpen(open)
          if (!open) resetCustomForm()
        }}
        title={t('custom.title')}
      >
        {/* p-2 -m-2: Platz für Focus-Ring (ring + ring-offset); kein overflow (schneidet Ringe ab) */}
        <div className="space-y-4 p-2 -m-2">
          <div className="space-y-2">
            <Label>{t('custom.name')}</Label>
            <Input
              value={customName}
              onChange={(e) => setCustomName(e.target.value)}
              placeholder={t('custom.namePlaceholder')}
            />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-2">
              <Label>{t('custom.einheit')}</Label>
              <Input
                value={customEinheit}
                onChange={(e) => setCustomEinheit(e.target.value)}
                placeholder={t('custom.einheitPlaceholder')}
              />
            </div>
            <div className="space-y-2">
              <Label>{t('custom.messmodus')}</Label>
              <Select
                value={customModus}
                onValueChange={(v) => setCustomModus(v as VerbrauchMessmodus)}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="abnahme">{t('messmodusLong.abnahme')}</SelectItem>
                  <SelectItem value="zunahme">{t('messmodusLong.zunahme')}</SelectItem>
                </SelectContent>
              </Select>
            </div>
            {showCustomDichte && (
              <>
                <div className="space-y-2">
                  <Label>{t('custom.dichte')}</Label>
                  <Input
                    type="number"
                    step="0.01"
                    value={customDichte}
                    onChange={(e) => setCustomDichte(e.target.value)}
                    placeholder={t('custom.dichtePlaceholder')}
                  />
                </div>
                <div className="space-y-2">
                  <Label>{t('custom.leergewicht')}</Label>
                  <Input
                    type="number"
                    step="0.1"
                    value={customLeer}
                    onChange={(e) => setCustomLeer(e.target.value)}
                    placeholder={t('custom.optional')}
                  />
                </div>
              </>
            )}
          </div>
        </div>
        <div className="flex justify-end gap-2 pt-4">
          <Button
            variant="outline"
            onClick={() => {
              setCreateOpen(false)
              resetCustomForm()
            }}
          >
            {tCommon('cancel')}
          </Button>
          <Button
            disabled={saving || !customName.trim()}
            onClick={() => void createCustom()}
          >
            {saving ? tCommon('creating') : tCommon('create')}
          </Button>
        </div>
      </ResponsiveModal>

      <ResponsiveModal
        open={!!editItem}
        onOpenChange={(open) => {
          if (!open) setEditItem(null)
        }}
        title={editItem ? t('edit.title', { name: editItem.name }) : t('edit.titleFallback')}
        description={
          editItem
            ? formatMediumSummary({ einheit: editItem.einheit, messmodus: editItem.messmodus })
            : undefined
        }
      >
        {editItem && (
          <>
            {/* p-2 -m-2: Platz für Focus-Ring; kein overflow (schneidet Ringe ab) */}
            <div className="space-y-4 p-2 -m-2">
              {editIsLiter && (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="space-y-2">
                    <Label>{t('custom.dichte')}</Label>
                    <Input
                      type="number"
                      step="0.01"
                      value={editDichte}
                      onChange={(e) => setEditDichte(e.target.value)}
                      placeholder={t('edit.dichtePlaceholder')}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label>{t('edit.leergewichtKanister')}</Label>
                    <Input
                      type="number"
                      step="0.1"
                      value={editLeer}
                      onChange={(e) => setEditLeer(e.target.value)}
                      placeholder={t('custom.optional')}
                    />
                  </div>
                </div>
              )}
              <AusruestungEditor
                medium={editItem}
                equipment={equipment}
                links={linksByMedium[editItem.id] ?? []}
                saving={saving}
                onAdd={(equipmentId) => void addLink(editItem.id, equipmentId)}
                onRemove={(equipmentId) => void removeLink(editItem.id, equipmentId)}
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 pt-4">
              <Button
                type="button"
                variant="outline"
                disabled={saving}
                onClick={() => {
                  const id = editItem.id
                  const nextActive = !editItem.ist_aktiv
                  setEditItem(null)
                  void setActive(id, nextActive)
                }}
              >
                {editItem.ist_aktiv ? (
                  <>
                    <PowerOff className="mr-2 h-4 w-4" />
                    {tc('disable')}
                  </>
                ) : (
                  <>
                    <Power className="mr-2 h-4 w-4" />
                    {tc('enable')}
                  </>
                )}
              </Button>
              <div className="flex gap-2 ml-auto">
                {editIsLiter ? (
                  <>
                    <Button variant="outline" onClick={() => setEditItem(null)}>
                      {tCommon('cancel')}
                    </Button>
                    <Button disabled={saving} onClick={() => void saveEdit()}>
                      {saving ? tCommon('saving') : tCommon('save')}
                    </Button>
                  </>
                ) : (
                  <Button onClick={() => setEditItem(null)}>{tCommon('done')}</Button>
                )}
              </div>
            </div>
          </>
        )}
      </ResponsiveModal>

      <ConfirmDialog
        open={!!deleteId}
        onOpenChange={(o) => !o && setDeleteId(null)}
        title={t('confirmDelete.title')}
        description={t('confirmDelete.description')}
        onConfirm={() => void handleDelete()}
      />
    </>
  )
}
