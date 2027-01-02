'use client'

import { useTranslations } from 'next-intl'
/** Dialog „Packlisten-Eintrag bearbeiten“ (#245): Anzahl, Gewicht, Bemerkung, Transport. */
import { useEffect, type Dispatch, type SetStateAction } from 'react'
import { ResponsiveModal } from '@/components/ui/responsive-modal'
import { Button } from '@/components/ui/button'
import { FeldFehler, useFeldFehler } from '@/components/ui/feld-fehler'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { WeightInput } from '@/components/ui/weight-input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { CategoryGroupedSelectField } from '@/components/category-select-grouped'
import { formatWeight, formatWeightForDisplay } from '@/lib/utils'
import { useRegelKurzLabel } from '@/hooks/use-equipment-labels'
import type { EquipmentItem, MainCategory, PackingItem, TransportVehicle } from '@/lib/db/types'
import type { CategoryWithMain } from '../_hooks/use-packliste-stammdaten'
import type { PackingItemFormState } from '../_lib/packing-item-form'

export type EditPackingItemDialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Bearbeiteter Eintrag (falls noch in der Liste) */
  editItem: PackingItem | undefined
  /** Gesetzt, wenn nur die Zeile eines Mitreisenden bearbeitet wird */
  editingForMitreisenderId: string | null
  packingItemForm: PackingItemFormState
  setPackingItemForm: Dispatch<SetStateAction<PackingItemFormState>>
  categories: CategoryWithMain[]
  mainCategories: MainCategory[]
  equipmentItems: EquipmentItem[]
  transportVehicles: TransportVehicle[]
  isLoading: boolean
  handleResetPackEntryWeight: () => void | Promise<void>
  handleUpdatePackingItem: () => void | Promise<void>
}

export function EditPackingItemDialog({
  open,
  onOpenChange,
  editItem,
  editingForMitreisenderId,
  packingItemForm,
  setPackingItemForm,
  categories,
  mainCategories,
  equipmentItems,
  transportVehicles,
  isLoading,
  handleResetPackEntryWeight,
  handleUpdatePackingItem,
}: EditPackingItemDialogProps) {
  const regelKurzLabel = useRegelKurzLabel()
  const t = useTranslations('packliste.editItem')
  const tc = useTranslations('common')
  const ta = useTranslations('packliste.addItem')
  const { melde, leere, feld, meldung } = useFeldFehler<'was' | 'kategorie'>()
  useEffect(() => {
    if (open) leere()
  }, [open, leere])

  const speichern = () => {
    const ohneWas = editItem?.is_temporaer && !packingItemForm.was.trim()
    const ohneKategorie = editItem?.is_temporaer && !packingItemForm.kategorieId.trim()
    if (ohneWas || ohneKategorie) {
      melde({
        ...(ohneWas && { was: ta('nameRequired') }),
        ...(ohneKategorie && { kategorie: ta('kategorieRequired') }),
      })
      return
    }
    void handleUpdatePackingItem()
  }

  return (
    <ResponsiveModal
      open={open}
      onOpenChange={onOpenChange}
      title={
        editingForMitreisenderId &&
        editItem?.is_temporaer
          ? t('title')
          : editingForMitreisenderId
            ? t('titlePerson')
            : t('title')
      }
    >
      <div className="space-y-4">
        {(() => {
          if (!editItem?.is_temporaer) return null
          return (
            <>
              <div>
                <Label htmlFor="edit-was">{t('was')}</Label>
                <Input
                  id="edit-was"
                  {...feld('was')}
                  value={packingItemForm.was}
                  onChange={(e) => setPackingItemForm({ ...packingItemForm, was: e.target.value })}
                  placeholder={t('wasPlaceholder')}
                />
                <FeldFehler {...meldung('was')} />
              </div>
              <div>
                <Label htmlFor="edit-kategorie">{t('kategorie')}</Label>
                <CategoryGroupedSelectField
                  triggerId="edit-kategorie"
                  value={packingItemForm.kategorieId}
                  feld={feld('kategorie')}
                  onValueChange={(v) => {
                    leere('kategorie')
                    setPackingItemForm({ ...packingItemForm, kategorieId: v })
                  }}
                  categories={categories}
                  mainCategories={mainCategories}
                />
                <FeldFehler {...meldung('kategorie')} />
              </div>
            </>
          )
        })()}
        <div>
          <Label htmlFor="edit-anzahl">{t('anzahl')}</Label>
          <Input
            id="edit-anzahl"
            type="number"
            min="1"
            value={packingItemForm.anzahl}
            onChange={(e) => setPackingItemForm({ ...packingItemForm, anzahl: e.target.value })}
          />
          {(() => {
            // Info-Tooltip: Zeigt, ob der Wert aus einer Mengenregel berechnet wurde.
            // Nutzer kann den Wert weiterhin manuell überschreiben.
            const eq = equipmentItems.find((e) => e.id === packingItemForm.gegenstandId)
            if (!eq?.mengenregel) return null
            return (
              <p className="text-[11px] text-muted-foreground mt-1">
                {t('fromRule', { rule: regelKurzLabel(eq.mengenregel) })}
              </p>
            )
          })()}
        </div>
        {(() => {
          if (!editItem) return null
          if (editingForMitreisenderId && editItem.mitreisenden_typ === 'pauschal') return null

          const isProfileEdit = !!editingForMitreisenderId
          const personEntry = isProfileEdit
            ? editItem.mitreisende?.find((m) => m.mitreisender_id === editingForMitreisenderId)
            : undefined
          const equipWeight = editItem.ausruestung_einzelgewicht
          const inheritedWeight = isProfileEdit
            ? editItem.is_temporaer
              ? editItem.einzelgewicht != null && editItem.einzelgewicht > 0
                ? editItem.einzelgewicht
                : null
              : editItem.einzelgewicht_override != null && editItem.einzelgewicht_override > 0
                ? editItem.einzelgewicht_override
                : equipWeight != null && equipWeight > 0
                  ? equipWeight
                  : null
            : equipWeight
          const hasOverride = isProfileEdit
            ? personEntry?.einzelgewicht_override != null &&
              personEntry.einzelgewicht_override > 0
            : !editItem.is_temporaer &&
              editItem.einzelgewicht_override != null &&
              editItem.einzelgewicht_override > 0

          return (
            <div className="space-y-3">
              <div>
                <Label htmlFor="edit-gewicht">
                  {isProfileEdit
                    ? t('weightPerson')
                    : t('weightVacation')}
                </Label>
                <WeightInput
                  id="edit-gewicht"
                  value={packingItemForm.gewicht}
                  onChange={(v) => setPackingItemForm({ ...packingItemForm, gewicht: v })}
                  placeholder={
                    inheritedWeight != null && inheritedWeight > 0
                      ? formatWeightForDisplay(inheritedWeight, 6)
                      : undefined
                  }
                  className="max-w-[180px]"
                />
                {!isProfileEdit &&
                  !editItem.is_temporaer &&
                  equipWeight != null &&
                  equipWeight > 0 && (
                    <p className="text-xs text-muted-foreground mt-1.5">
                      {t('equipmentWeight', { weight: formatWeight(equipWeight, 1) })}
                    </p>
                  )}
              </div>
              {hasOverride && (
                <div className="rounded-lg border border-amber-200 bg-amber-50/80 dark:bg-amber-950/20 px-3 py-2 space-y-2">
                  <p className="text-xs text-amber-800 dark:text-amber-200">
                    {isProfileEdit
                      ? inheritedWeight != null && inheritedWeight > 0
                        ? t('overrideFromStandard', { weight: formatWeight(inheritedWeight, 1) })
                        : t('overridePerson')
                      : equipWeight != null && equipWeight > 0
                        ? t('overrideFromEquipment', { weight: formatWeight(equipWeight, 1) })
                        : t('overrideVacation')}
                  </p>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-8 text-xs"
                    disabled={isLoading}
                    onClick={handleResetPackEntryWeight}
                  >
                    {isProfileEdit ? t('resetStandard') : t('resetEquipment')}
                  </Button>
                </div>
              )}
            </div>
          )
        })()}
        {!editingForMitreisenderId && (
        <div>
          <Label htmlFor="edit-bemerkung">{t('bemerkung')}</Label>
          <Input
            id="edit-bemerkung"
            placeholder={t('bemerkungPlaceholder')}
            value={packingItemForm.bemerkung}
            onChange={(e) => setPackingItemForm({ ...packingItemForm, bemerkung: e.target.value })}
          />
        </div>
        )}
        <div>
          <Label htmlFor="edit-transport">{t('transport')}</Label>
          <Select
            value={packingItemForm.transportId || undefined}
            onValueChange={(v) =>
              setPackingItemForm({
                ...packingItemForm,
                transportId: v,
              })
            }
          >
            <SelectTrigger id="edit-transport">
              <SelectValue placeholder={t('noTransport')} />
            </SelectTrigger>
            <SelectContent>
              {transportVehicles.map((tv) => (
                <SelectItem key={tv.id} value={tv.id}>
                  {tv.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {!packingItemForm.transportId && (
            <p className="text-xs text-muted-foreground mt-1">
              {t('noTransportHint')}
            </p>
          )}
        </div>
        <Button onClick={speichern} disabled={isLoading} className="w-full">
          {isLoading ? t('updating') : tc('updateSubmit')}
        </Button>
      </div>
    </ResponsiveModal>
  )
}
