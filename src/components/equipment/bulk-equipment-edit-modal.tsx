'use client'

import { useEffect, useMemo, useState } from 'react'
import { useTranslations } from 'next-intl'
import { BulkEditField } from '@/components/bulk-edit-field'
import { CategoryGroupedSelectField, type CategoryWithMainTitle } from '@/components/category-select-grouped'
import { EquipmentTagsBlock } from '@/components/equipment/equipment-tags-block'
import { IndividuelleMitreisendeAuswahl } from '@/components/equipment/individuelle-mitreisende-auswahl'
import { Button } from '@/components/ui/button'
import { ResponsiveModal } from '@/components/ui/responsive-modal'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useEquipmentStatusLabel } from '@/hooks/use-equipment-labels'
import {
  anzahlMitGesperrtenFeldern,
  bulkEquipmentVorgaben,
  festInstalliertOhneTransport,
  type BulkEquipmentPatch,
} from '@/lib/bulk-equipment'
import type { EquipmentItem, MainCategory, TransportVehicle } from '@/lib/db/types'
import {
  MITREISENDEN_TYPEN_FORM,
  getEquipmentStatusFieldLocks,
  isAusgemustertStatus,
  isFestInstalliertStatus,
  type MitreisendenZeile,
  type TagGroupForEquipment,
} from '@/lib/equipment-form'
import { EQUIPMENT_STATUS_VALUES, type EquipmentStatus } from '@/lib/equipment-import'

type Feld = 'kategorie' | 'transport' | 'status' | 'gepacktFuer' | 'standard' | 'abreisetag' | 'tagsAdd' | 'tagsRemove'

interface Werte {
  kategorieId: string
  /** `none` = kein Transport, leer = noch nichts gewählt */
  transportId: string
  status: EquipmentStatus | ''
  typ: EquipmentItem['mitreisenden_typ'] | ''
  personen: string[]
  standard: 'ja' | 'nein' | ''
  abreisetag: 'ja' | 'nein' | ''
  tagsAdd: string[]
  tagsRemove: string[]
}

const jaNein = (wert: boolean | undefined) => (wert === undefined ? '' : wert ? 'ja' : 'nein')

function startWerte(items: EquipmentItem[]): Werte {
  const v = bulkEquipmentVorgaben(items)
  return {
    kategorieId: v.kategorie_id ?? '',
    transportId: v.transport_id === undefined ? '' : (v.transport_id ?? 'none'),
    status: EQUIPMENT_STATUS_VALUES.find((s) => s === v.status) ?? '',
    typ: v.mitreisenden_typ ?? '',
    personen: [],
    standard: jaNein(v.is_standard),
    abreisetag: jaNein(v.erst_abreisetag_gepackt),
    tagsAdd: [],
    tagsRemove: [],
  }
}

interface BulkEquipmentEditModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  items: EquipmentItem[]
  categories: CategoryWithMainTitle[]
  mainCategories: MainCategory[]
  transportVehicles: TransportVehicle[]
  tagGroups: TagGroupForEquipment[]
  mitreisende: MitreisendenZeile[]
  onConfirm: (patch: BulkEquipmentPatch) => void
  isSaving?: boolean
}

/** Mehrere Gegenstände bearbeiten – wie in der Packliste ändert nur, was angehakt ist. */
export function BulkEquipmentEditModal({
  open,
  onOpenChange,
  items,
  categories,
  mainCategories,
  transportVehicles,
  tagGroups,
  mitreisende,
  onConfirm,
  isSaving = false,
}: BulkEquipmentEditModalProps) {
  const t = useTranslations('equipment.bulkEdit')
  const tf = useTranslations('equipment.form')
  const tmt = useTranslations('equipment.mitreisendenTyp')
  const tc = useTranslations('common')
  const statusLabel = useEquipmentStatusLabel()
  const [aktiv, setAktiv] = useState<ReadonlySet<Feld>>(() => new Set())
  const [werte, setWerte] = useState<Werte>(() => startWerte(items))
  const [weitereOffen, setWeitereOffen] = useState(false)

  // Nur beim Öffnen vorbelegen – ein Abgleich im Hintergrund darf Eingaben nicht zurücksetzen
  useEffect(() => {
    if (!open) return
    setAktiv(new Set())
    setWerte(startWerte(items))
    setWeitereOffen(false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  const setze = <K extends keyof Werte>(feld: K, wert: Werte[K]) => setWerte((prev) => ({ ...prev, [feld]: wert }))

  const neuerStatus = aktiv.has('status') ? werte.status : ''
  const sperren = getEquipmentStatusFieldLocks(neuerStatus)
  const gesperrt: Partial<Record<Feld, boolean>> = {
    gepacktFuer: sperren.gepacktFuerLocked,
    standard: sperren.standardLocked,
    abreisetag: sperren.erstAbreisetagLocked,
    tagsAdd: sperren.tagsLocked,
    tagsRemove: sperren.tagsLocked,
  }
  const istAktiv = (feld: Feld) => aktiv.has(feld) && !gesperrt[feld]

  const vorhandeneTagGruppen = useMemo(() => {
    const vorhanden = new Set(items.flatMap((i) => (i.tags ?? []).map((tag) => tag.id)))
    return tagGroups
      .map((g) => ({ ...g, tags: g.tags.filter((tag) => vorhanden.has(tag.id)) }))
      .filter((g) => g.tags.length > 0)
  }, [items, tagGroups])

  /** Vollständige Änderung oder `null`, solange ein angehaktes Feld noch leer ist */
  const patch = useMemo<BulkEquipmentPatch | null>(() => {
    const p: BulkEquipmentPatch = {}
    const an = (feld: Feld) => aktiv.has(feld) && !gesperrt[feld]
    if (an('kategorie')) {
      if (!werte.kategorieId) return null
      p.kategorie_id = werte.kategorieId
    }
    if (an('transport')) {
      if (!werte.transportId) return null
      p.transport_id = werte.transportId === 'none' ? null : werte.transportId
    }
    if (an('status')) {
      if (!werte.status) return null
      p.status = werte.status
    }
    if (an('gepacktFuer')) {
      if (!werte.typ || (werte.typ === 'ausgewaehlte' && werte.personen.length === 0)) return null
      p.mitreisenden_typ = werte.typ
      if (werte.typ === 'ausgewaehlte') p.standard_mitreisende = werte.personen
    }
    if (an('standard')) {
      if (!werte.standard) return null
      p.is_standard = werte.standard === 'ja'
    }
    if (an('abreisetag')) {
      if (!werte.abreisetag) return null
      p.erst_abreisetag_gepackt = werte.abreisetag === 'ja'
    }
    if (an('tagsAdd')) {
      if (werte.tagsAdd.length === 0) return null
      p.tags_add = werte.tagsAdd
    }
    if (an('tagsRemove')) {
      if (werte.tagsRemove.length === 0) return null
      p.tags_remove = werte.tagsRemove
    }
    return Object.keys(p).length > 0 ? p : null
    // `gesperrt` hängt nur von `aktiv` und `werte.status` ab
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aktiv, werte])

  const ohneTransport = patch ? festInstalliertOhneTransport(items, patch) : 0
  const gesperrteItems =
    !neuerStatus && (['gepacktFuer', 'standard', 'tagsAdd', 'tagsRemove'] as const).some(istAktiv)
      ? anzahlMitGesperrtenFeldern(items)
      : 0

  /** Gemeinsame Angaben eines Feldes */
  const feld = (name: Feld, label: string) => ({
    label,
    active: istAktiv(name),
    disabled: !!gesperrt[name],
    hint: gesperrt[name] ? t('lockedByStatus') : undefined,
    onActiveChange: (an: boolean) =>
      setAktiv((prev) => {
        const next = new Set(prev)
        if (an) next.add(name)
        else next.delete(name)
        return next
      }),
  })

  const jaNeinAuswahl = (name: 'standard' | 'abreisetag', label: string) => (
    <Select value={werte[name]} onValueChange={(v) => setze(name, v as 'ja' | 'nein')}>
      <SelectTrigger aria-label={label}>
        <SelectValue placeholder={t('pickValue')} />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="ja">{t('yes')}</SelectItem>
        <SelectItem value="nein">{t('no')}</SelectItem>
      </SelectContent>
    </Select>
  )

  const umschalten = (name: 'tagsAdd' | 'tagsRemove') => (tagId: string, an: boolean) =>
    setWerte((prev) => ({ ...prev, [name]: an ? [...prev[name], tagId] : prev[name].filter((id) => id !== tagId) }))

  return (
    <ResponsiveModal
      open={open}
      onOpenChange={onOpenChange}
      title={t('title', { count: items.length })}
      description={t('description')}
      contentClassName="sm:max-w-md sm:max-h-[90vh] sm:overflow-y-auto"
    >
      <div className="space-y-3 pt-2">
        <BulkEditField {...feld('kategorie', t('changeKategorie'))}>
          <CategoryGroupedSelectField
            ariaLabel={tf('kategorieShort')}
            value={werte.kategorieId}
            onValueChange={(v) => setze('kategorieId', v)}
            categories={categories}
            mainCategories={mainCategories}
            placeholder={tf('kategoriePlaceholder')}
            scrollTarget={werte.kategorieId ? { kind: 'categoryRow', categoryId: werte.kategorieId } : null}
          />
        </BulkEditField>

        <BulkEditField {...feld('transport', t('changeTransport'))}>
          <Select value={werte.transportId} onValueChange={(v) => setze('transportId', v)}>
            <SelectTrigger aria-label={tf('transport')}>
              <SelectValue placeholder={t('pickTransport')} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="none">{tf('noTransport')}</SelectItem>
              {transportVehicles.map((tv) => (
                <SelectItem key={tv.id} value={tv.id}>
                  {tv.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </BulkEditField>

        <BulkEditField {...feld('status', t('changeStatus'))}>
          <Select value={werte.status} onValueChange={(v) => setze('status', v as EquipmentStatus)}>
            <SelectTrigger aria-label={tf('status')}>
              <SelectValue placeholder={t('pickStatus')} />
            </SelectTrigger>
            <SelectContent>
              {EQUIPMENT_STATUS_VALUES.map((status) => (
                <SelectItem key={status} value={status}>
                  {statusLabel(status)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {isFestInstalliertStatus(neuerStatus) && (
            <p className="text-xs text-muted-foreground">{t('statusFestHint')}</p>
          )}
          {isAusgemustertStatus(neuerStatus) && (
            <p className="text-xs text-muted-foreground">{t('statusAusgemustertHint')}</p>
          )}
        </BulkEditField>

        <BulkEditField {...feld('gepacktFuer', t('changeGepacktFuer'))}>
          <Select value={werte.typ} onValueChange={(v) => setze('typ', v as EquipmentItem['mitreisenden_typ'])}>
            <SelectTrigger aria-label={tf('gepacktFuer')}>
              <SelectValue placeholder={t('pickValue')} />
            </SelectTrigger>
            <SelectContent>
              {MITREISENDEN_TYPEN_FORM.map((typ) => (
                <SelectItem key={typ} value={typ}>
                  {tmt(`${typ}.label`)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {werte.typ === 'ausgewaehlte' && (
            <IndividuelleMitreisendeAuswahl
              mitreisende={mitreisende}
              standardMitreisendeIds={werte.personen}
              onStandardMitreisendeChange={(next) => setze('personen', next)}
              extraOpen={weitereOffen}
              onExtraOpenChange={setWeitereOffen}
            />
          )}
        </BulkEditField>

        <BulkEditField {...feld('standard', t('changeStandard'))}>
          {jaNeinAuswahl('standard', tf('alsStandard'))}
        </BulkEditField>

        <BulkEditField {...feld('abreisetag', t('changeAbreisetag'))}>
          {jaNeinAuswahl('abreisetag', tf('erstAbreisetag'))}
        </BulkEditField>

        {tagGroups.length > 0 && (
          <BulkEditField {...feld('tagsAdd', t('tagsAdd'))}>
            <p className="text-xs text-muted-foreground">{t('tagsAddHint')}</p>
            <EquipmentTagsBlock
              groups={tagGroups}
              selectedTagIds={werte.tagsAdd}
              onToggleTag={umschalten('tagsAdd')}
              idPrefix="bulk-add"
            />
          </BulkEditField>
        )}

        {vorhandeneTagGruppen.length > 0 && (
          <BulkEditField {...feld('tagsRemove', t('tagsRemove'))}>
            <EquipmentTagsBlock
              groups={vorhandeneTagGruppen}
              selectedTagIds={werte.tagsRemove}
              onToggleTag={umschalten('tagsRemove')}
              idPrefix="bulk-remove"
            />
          </BulkEditField>
        )}

        {gesperrteItems > 0 && (
          <p className="text-xs text-muted-foreground">{t('lockedItems', { count: gesperrteItems })}</p>
        )}
        {ohneTransport > 0 && (
          <p role="alert" className="text-sm text-destructive">
            {t('festOhneTransport', { count: ohneTransport })}
          </p>
        )}

        <Button
          type="button"
          className="w-full"
          disabled={!patch || ohneTransport > 0 || isSaving}
          onClick={() => patch && onConfirm(patch)}
        >
          {isSaving ? tc('saving') : t('apply')}
        </Button>
      </div>
    </ResponsiveModal>
  )
}
