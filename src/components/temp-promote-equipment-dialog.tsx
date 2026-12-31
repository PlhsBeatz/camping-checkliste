'use client'

import { useTranslations } from 'next-intl'
import { EquipmentFormDialog } from '@/components/equipment/equipment-form-dialog'
import { Checkbox } from '@/components/ui/checkbox'
import { Label } from '@/components/ui/label'
import type { TempPromoteEquipmentDialogState } from '@/hooks/use-temp-promote-equipment'

/** Identischer Drawer/Dialog wie auf der Vorschläge-Seite – nur Darstellung, State im Hook. */
export function TempPromoteEquipmentDialog({ state }: { state: TempPromoteEquipmentDialogState }) {
  const t = useTranslations('vorschlaege.promote')
  const {
    open,
    onOpenChange,
    suggestion,
    form,
    setForm,
    hints,
    categories,
    mainCategories,
    transportVehicles,
    tagGroups,
    mitreisende,
    individuelleMitreisendeExtraOpen,
    setIndividuelleMitreisendeExtraOpen,
    categorySelectScrollTarget,
    replaceTempInFuturePacklists,
    setReplaceTempInFuturePacklists,
    categorySuggestion,
    categoryLoading,
    isSaving,
    onSave,
  } = state

  return (
    <EquipmentFormDialog
      neu
      idPrefix="add-eq"
      open={open}
      onOpenChange={onOpenChange}
      title={t('title')}
      description={
        suggestion
          ? t('description', { was: String(suggestion.payload.was ?? '') })
          : undefined
      }
      value={form}
      onChange={setForm}
      categories={categories}
      mainCategories={mainCategories}
      transportVehicles={transportVehicles}
      tagGroups={tagGroups}
      mitreisende={mitreisende}
      individuelleMitreisendeExtraOpen={individuelleMitreisendeExtraOpen}
      onIndividuelleMitreisendeExtraOpenChange={setIndividuelleMitreisendeExtraOpen}
      categorySelectScrollTarget={categorySelectScrollTarget}
      sessionKey={suggestion ? `temp-promote:${suggestion.id}` : 'temp-promote'}
      prefillHints={hints}
      onSave={onSave}
      isSaving={isSaving}
      gegenstandExtra={
        <div className="flex items-start gap-2 rounded-md border px-3 py-2">
          <Checkbox
            id="replace-temp-in-future-packlists"
            checked={replaceTempInFuturePacklists}
            onCheckedChange={(c) => setReplaceTempInFuturePacklists(!!c)}
            className="mt-0.5"
          />
          <div className="space-y-0.5">
            <Label
              htmlFor="replace-temp-in-future-packlists"
              className="cursor-pointer text-sm font-normal"
            >
              {t('replaceLabel')}
            </Label>
            <p className="text-xs text-muted-foreground">
              {t('replaceHint')}
            </p>
          </div>
        </div>
      }
      kategorieHinweis={
        <div className="space-y-1 empty:hidden">
          {categoryLoading && (
            <p className="text-sm text-muted-foreground">{t('categoryLoading')}</p>
          )}
          {categorySuggestion?.duplicate && (
            <p className="text-sm text-amber-800 dark:text-amber-200">
              {t('duplicate', { was: categorySuggestion.duplicate.was })}
            </p>
          )}
          {categorySuggestion && !categorySuggestion.duplicate && !form.kategorie_id && (
            <p className="text-sm text-muted-foreground">{categorySuggestion.begruendung}</p>
          )}
        </div>
      }
      gepacktFuerVorgeschlagen={!!categorySuggestion?.gepackt_fuer}
    />
  )
}
