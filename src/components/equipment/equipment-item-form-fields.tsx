'use client'

import type { ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { Lock, Plus, Star, X } from 'lucide-react'
import { AuswahlListe, HakenZeile } from '@/components/auswahl-felder'
import {
  CategoryGroupedSelectField,
  type CategorySelectScrollTarget,
} from '@/components/category-select-grouped'
import { EquipmentTagsBlock } from '@/components/equipment/equipment-tags-block'
import { IndividuelleMitreisendeAuswahl } from '@/components/equipment/individuelle-mitreisende-auswahl'
import { MengenRegelEditor } from '@/components/mengen-regel-editor'
import { Button } from '@/components/ui/button'
import { CalendarDatePicker } from '@/components/ui/calendar-date-picker'
import { FeldFehler, type FeldBindung } from '@/components/ui/feld-fehler'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { WeightInput } from '@/components/ui/weight-input'
import { useEquipmentStatusLabel } from '@/hooks/use-equipment-labels'
import { todayInAppTimezone } from '@/lib/app-timezone'
import type { Category, MainCategory } from '@/lib/db/types'
import {
  addEquipmentLinkField,
  applyEquipmentStatusChange,
  applyMengenRegelChange,
  getEquipmentStatusFieldLocks,
  hasPauschaleForCategory,
  isAusgemustertStatus,
  isFestInstalliertStatus,
  MITREISENDEN_TYPEN_FORM,
  removeEquipmentLinkField,
  updateEquipmentLinkField,
  type EquipmentFormValues,
  type EquipmentPflichtfeld,
  type MitreisendenZeile,
  type TagGroupForEquipment,
} from '@/lib/equipment-form'
import { EQUIPMENT_STATUS_VALUES, type EquipmentStatus } from '@/lib/equipment-import'

const STATUS_BESCHREIBUNG = {
  Normal: 'normal',
  'Immer gepackt': 'immerGepackt',
  'Fest Installiert': 'festInstalliert',
  Ausgemustert: 'ausgemustert',
} as const satisfies Record<EquipmentStatus, string>

export type EquipmentFormCategory = Pick<
  Category,
  'id' | 'titel' | 'hauptkategorie_id' | 'pauschalgewicht'
> & {
  hauptkategorie_titel: string
  reihenfolge?: number
}

export type EquipmentFormTransport = { id: string; name: string }

export interface EquipmentFormBasisProps {
  value: EquipmentFormValues
  onChange: (next: EquipmentFormValues) => void
  idPrefix: string
  /** Hinweise an fehlenden Pflichtangaben */
  pflicht?: FeldBindung<EquipmentPflichtfeld>
}

export type VerknuepfterGegenstand = { id: string; was: string }

export function EquipmentGegenstandFelder({
  value,
  onChange,
  idPrefix,
  pflicht,
  categories,
  mainCategories,
  transportVehicles,
  categorySelectScrollTarget = null,
  kategorieHinweis,
  ersetztDurch = null,
  vorgaenger = null,
  onOpenRelatedItem,
}: EquipmentFormBasisProps & {
  categories: EquipmentFormCategory[]
  mainCategories: MainCategory[]
  transportVehicles: EquipmentFormTransport[]
  categorySelectScrollTarget?: CategorySelectScrollTarget | null
  /** z. B. Vorschlag oder ähnlicher Eintrag, direkt unter der Kategorie */
  kategorieHinweis?: ReactNode
  ersetztDurch?: VerknuepfterGegenstand | null
  vorgaenger?: VerknuepfterGegenstand | null
  onOpenRelatedItem?: (id: string) => void
}) {
  const tf = useTranslations('equipment.form')
  const relatedLink = (item: VerknuepfterGegenstand) =>
    function RelatedLink(chunks: ReactNode) {
      return onOpenRelatedItem ? (
        <button
          type="button"
          className="underline underline-offset-2 hover:text-foreground"
          onClick={() => onOpenRelatedItem(item.id)}
        >
          {chunks}
        </button>
      ) : (
        chunks
      )
    }

  return (
    <div className="space-y-5">
      <div className="grid gap-4 md:grid-cols-2">
        <div className="min-w-0 space-y-1.5">
          <Label htmlFor={`${idPrefix}-was`}>{tf('was')}</Label>
          <Input
            id={`${idPrefix}-was`}
            {...pflicht?.feld('was')}
            value={value.was}
            onChange={(e) => onChange({ ...value, was: e.target.value })}
            placeholder={tf('wasPlaceholder')}
          />
          {pflicht && <FeldFehler {...pflicht.meldung('was')} />}
        </div>
        <div className="min-w-0 space-y-1.5">
          <Label htmlFor={`${idPrefix}-kategorie`}>{tf('kategorie')}</Label>
          <CategoryGroupedSelectField
            triggerId={`${idPrefix}-kategorie`}
            value={value.kategorie_id}
            feld={pflicht?.feld('kategorie_id')}
            onValueChange={(kategorie_id) => {
              pflicht?.leere('kategorie_id')
              onChange({ ...value, kategorie_id })
            }}
            categories={categories}
            mainCategories={mainCategories}
            scrollTarget={categorySelectScrollTarget}
          />
          {pflicht && <FeldFehler {...pflicht.meldung('kategorie_id')} />}
        </div>
        {kategorieHinweis && <div className="empty:hidden md:col-span-2">{kategorieHinweis}</div>}
      </div>

      <StatusUndTransport
        value={value}
        onChange={onChange}
        idPrefix={idPrefix}
        pflicht={pflicht}
        transportVehicles={transportVehicles}
      />

      {ersetztDurch && (
        <p className="text-sm text-muted-foreground">
          {tf.rich('ersetztDurch', { name: ersetztDurch.was, link: relatedLink(ersetztDurch) })}
        </p>
      )}
      {vorgaenger && (
        <p className="text-sm text-muted-foreground">
          {tf.rich('nachfolgerVon', { name: vorgaenger.was, link: relatedLink(vorgaenger) })}
        </p>
      )}
    </div>
  )
}

function StatusUndTransport({
  value,
  onChange,
  idPrefix,
  pflicht,
  transportVehicles,
}: EquipmentFormBasisProps & { transportVehicles: EquipmentFormTransport[] }) {
  const tf = useTranslations('equipment.form')
  const statusLabel = useEquipmentStatusLabel()
  const { transportRequired } = getEquipmentStatusFieldLocks(value.status)
  return (
    <>
      <AuswahlListe
        label={tf('status')}
        zweispaltig
        optionen={EQUIPMENT_STATUS_VALUES.map((status) => ({
          value: status as string,
          label: statusLabel(status),
          beschreibung: tf(`statusBeschreibung.${STATUS_BESCHREIBUNG[status]}`),
        }))}
        wert={value.status}
        onWertChange={(status) => {
          pflicht?.leere('transport_id')
          onChange(applyEquipmentStatusChange(value, status))
        }}
      />
      <div className="grid gap-4 md:grid-cols-2">
        {isAusgemustertStatus(value.status) && (
          <div className="min-w-0 space-y-1.5">
            <Label>{tf('ausgemustertAm')}</Label>
            <CalendarDatePicker
              value={value.ausgemustert_am}
              onChange={(ausgemustert_am) => onChange({ ...value, ausgemustert_am })}
              placeholder={tf('datePlaceholder')}
              dialogTitle={tf('ausgemustertAm')}
            />
          </div>
        )}
        <div className="min-w-0 space-y-1.5">
          <Label htmlFor={`${idPrefix}-transport`}>
            {transportRequired ? tf('transportRequired') : tf('transport')}
          </Label>
          <Select
            value={value.transport_id}
            onValueChange={(transport_id) => {
              pflicht?.leere('transport_id')
              onChange({ ...value, transport_id })
            }}
          >
            <SelectTrigger id={`${idPrefix}-transport`} {...pflicht?.feld('transport_id')}>
              <SelectValue placeholder={tf('noTransport')} />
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
          {pflicht && <FeldFehler {...pflicht.meldung('transport_id')} />}
          {transportRequired && (
            <p className="text-sm text-muted-foreground">{tf('transportPflichtHinweis')}</p>
          )}
        </div>
      </div>
    </>
  )
}

export function EquipmentMengeFelder({
  value,
  onChange,
  idPrefix,
  categories,
  mainCategories,
}: EquipmentFormBasisProps & {
  categories: EquipmentFormCategory[]
  mainCategories: MainCategory[]
}) {
  const tf = useTranslations('equipment.form')
  const hasPauschale = hasPauschaleForCategory(value.kategorie_id, categories, mainCategories)
  const inPauschale = hasPauschale && value.in_pauschale_inbegriffen
  return (
    <div className="space-y-4">
      <MengenRegelEditor
        idPrefix={idPrefix}
        value={value.mengenregel}
        onChange={(regel) => onChange(applyMengenRegelChange(value, regel))}
        anzahl={value.standard_anzahl}
        onAnzahlChange={(standard_anzahl) => onChange({ ...value, standard_anzahl })}
        ohneKinder={value.mitreisenden_typ === 'pauschal'}
        nurFest={isFestInstalliertStatus(value.status)}
      />
      {!inPauschale && (
        <div className="w-40 space-y-1.5">
          <Label htmlFor={`${idPrefix}-gewicht`}>{tf('gewicht')}</Label>
          <WeightInput
            id={`${idPrefix}-gewicht`}
            value={value.einzelgewicht}
            onChange={(einzelgewicht) => onChange({ ...value, einzelgewicht })}
            placeholder={tf('gewichtPlaceholder')}
          />
        </div>
      )}
      {hasPauschale && (
        <HakenZeile
          id={`${idPrefix}-in-pauschale`}
          checked={inPauschale}
          onCheckedChange={(an) =>
            onChange(
              an
                ? { ...value, in_pauschale_inbegriffen: true, einzelgewicht: '' }
                : { ...value, in_pauschale_inbegriffen: false }
            )
          }
        >
          {tf('inPauschale')}
        </HakenZeile>
      )}
    </div>
  )
}

export function EquipmentPackenFelder({
  value,
  onChange,
  idPrefix,
  tagGroups,
  mitreisende,
  individuelleMitreisendeExtraOpen,
  onIndividuelleMitreisendeExtraOpenChange,
  gepacktFuerHinweis,
}: EquipmentFormBasisProps & {
  tagGroups: TagGroupForEquipment[]
  mitreisende: MitreisendenZeile[]
  individuelleMitreisendeExtraOpen: boolean
  onIndividuelleMitreisendeExtraOpenChange: (open: boolean) => void
  gepacktFuerHinweis?: ReactNode
}) {
  const tf = useTranslations('equipment.form')
  const tmt = useTranslations('equipment.mitreisendenTyp')

  // Nicht auf der Packliste: keine Einstellungen, die ohnehin nicht wirken
  if (getEquipmentStatusFieldLocks(value.status).gepacktFuerLocked) {
    return (
      <p className="flex items-center gap-2.5 rounded-lg bg-brand-muted px-3.5 py-3 text-sm">
        <Lock className="h-4 w-4 shrink-0" aria-hidden />
        {isAusgemustertStatus(value.status) ? tf('packenAusgemustert') : tf('packenFest')}
      </p>
    )
  }

  return (
    <div className="space-y-5">
      <div className="space-y-2">
        <AuswahlListe
          label={tf('gepacktFuer')}
          optionen={MITREISENDEN_TYPEN_FORM.map((typ) => ({
            value: typ,
            label: tmt(`${typ}.title`),
            beschreibung: tmt(`${typ}.description`),
          }))}
          wert={value.mitreisenden_typ}
          onWertChange={(mitreisenden_typ) => onChange({ ...value, mitreisenden_typ })}
        />
        {gepacktFuerHinweis}
      </div>
      {value.mitreisenden_typ === 'ausgewaehlte' && (
        <IndividuelleMitreisendeAuswahl
          mitreisende={mitreisende}
          standardMitreisendeIds={value.standard_mitreisende}
          onStandardMitreisendeChange={(standard_mitreisende) =>
            onChange({ ...value, standard_mitreisende })
          }
          extraOpen={individuelleMitreisendeExtraOpen}
          onExtraOpenChange={onIndividuelleMitreisendeExtraOpenChange}
        />
      )}
      <div>
        <HakenZeile
          id={`${idPrefix}-is-standard`}
          checked={value.is_standard}
          onCheckedChange={(is_standard) => onChange({ ...value, is_standard })}
        >
          <span className="flex items-center gap-2">
            <Star className="h-4 w-4 fill-brand-orange text-accent-orange" aria-hidden />
            {tf('alsStandard')}
          </span>
        </HakenZeile>
        <HakenZeile
          id={`${idPrefix}-erst-abreisetag`}
          checked={value.erst_abreisetag_gepackt}
          onCheckedChange={(erst_abreisetag_gepackt) => onChange({ ...value, erst_abreisetag_gepackt })}
        >
          {tf('erstAbreisetag')}
        </HakenZeile>
      </div>
      <section className="space-y-3">
        <h4 className="text-sm font-semibold">{tf('nurBestimmteReisen')}</h4>
        <EquipmentTagsBlock
          groups={tagGroups}
          selectedTagIds={value.tags}
          onToggleTag={(tagId, checked) =>
            onChange({
              ...value,
              tags: checked ? [...value.tags, tagId] : value.tags.filter((id) => id !== tagId),
            })
          }
          idPrefix={idPrefix}
        />
      </section>
    </div>
  )
}

export function EquipmentDetailsFelder({
  value,
  onChange,
  idPrefix,
  mitAnschaffungsdatum = true,
  angelegtHinweis,
  extra,
}: EquipmentFormBasisProps & {
  mitAnschaffungsdatum?: boolean
  /** „Angelegt 15.03.2026“, falls kein Anschaffungsdatum bekannt ist */
  angelegtHinweis?: string | null
  /** z. B. Entweder-oder */
  extra?: ReactNode
}) {
  const tf = useTranslations('equipment.form')
  const tc = useTranslations('common')
  return (
    <div className="space-y-5">
      <div className="space-y-1.5">
        <Label htmlFor={`${idPrefix}-details`}>{tf('beschreibung')}</Label>
        <Textarea
          id={`${idPrefix}-details`}
          value={value.details}
          onChange={(e) => onChange({ ...value, details: e.target.value })}
          placeholder={tf('detailsPlaceholder')}
          rows={3}
        />
      </div>

      <div className="space-y-2">
        {value.links.length > 0 && <Label>{tf('links')}</Label>}
        {value.links.map((link, idx) => (
          <div key={idx} className="flex items-center gap-1">
            <Input
              value={link.url}
              aria-label={tf('linkUrl', { nr: idx + 1 })}
              inputMode="url"
              onChange={(e) => onChange(updateEquipmentLinkField(value, idx, e.target.value))}
              placeholder="https://…"
            />
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-11 w-11 shrink-0 text-muted-foreground"
              aria-label={tf('removeLink')}
              onClick={() => onChange(removeEquipmentLinkField(value, idx))}
            >
              <X className="h-4 w-4" />
            </Button>
          </div>
        ))}
        <Button
          type="button"
          variant="outline"
          className="h-11"
          onClick={() => onChange(addEquipmentLinkField(value))}
        >
          <Plus className="mr-1.5 h-4 w-4" />
          {tf('addLink')}
        </Button>
      </div>

      {mitAnschaffungsdatum && (
        <div className="space-y-1.5">
          <Label>{tf('anschaffungsdatum')}</Label>
          <div className="flex flex-wrap items-center gap-2">
            <div className="w-full min-w-[12rem] max-w-xs flex-1">
              <CalendarDatePicker
                value={value.anschaffungsdatum}
                onChange={(anschaffungsdatum) => onChange({ ...value, anschaffungsdatum })}
                placeholder={tc('optional')}
                dialogTitle={tf('anschaffungsdatum')}
              />
            </div>
            {value.anschaffungsdatum ? (
              <Button
                type="button"
                variant="ghost"
                onClick={() => onChange({ ...value, anschaffungsdatum: '' })}
              >
                {tf('remove')}
              </Button>
            ) : (
              <Button
                type="button"
                variant="outline"
                onClick={() => onChange({ ...value, anschaffungsdatum: todayInAppTimezone() })}
              >
                {tf('today')}
              </Button>
            )}
          </div>
          {angelegtHinweis && <p className="text-sm text-muted-foreground">{angelegtHinweis}</p>}
        </div>
      )}
      {extra}
    </div>
  )
}

export interface EquipmentItemFormFieldsProps extends EquipmentFormBasisProps {
  categories: EquipmentFormCategory[]
  mainCategories: MainCategory[]
  transportVehicles: EquipmentFormTransport[]
  tagGroups: TagGroupForEquipment[]
  mitreisende: MitreisendenZeile[]
  individuelleMitreisendeExtraOpen: boolean
  onIndividuelleMitreisendeExtraOpenChange: (open: boolean) => void
}

/**
 * Alle Felder untereinander, ohne Name und Kategorie – für den Packlisten-Dialog, der beides schon abfragt.
 * Der Ausrüstungsdialog zeigt dieselben Bausteine als Bereiche (`EquipmentFormDialog`).
 */
export function EquipmentItemFormFields({
  categories,
  mainCategories,
  transportVehicles,
  tagGroups,
  mitreisende,
  individuelleMitreisendeExtraOpen,
  onIndividuelleMitreisendeExtraOpenChange,
  ...basis
}: EquipmentItemFormFieldsProps) {
  const tf = useTranslations('equipment.form')
  const abschnitt = (titel: string, inhalt: ReactNode) => (
    <section className="space-y-3">
      <h3 className="text-base font-semibold text-brand-heading">{titel}</h3>
      {inhalt}
    </section>
  )
  return (
    <div className="space-y-8">
      {abschnitt(
        tf('mengeUndGewicht'),
        <EquipmentMengeFelder {...basis} categories={categories} mainCategories={mainCategories} />
      )}
      {abschnitt(
        tf('sectionMitnahme'),
        <StatusUndTransport {...basis} transportVehicles={transportVehicles} />
      )}
      {abschnitt(
        tf('sectionPacken'),
        <EquipmentPackenFelder
          {...basis}
          tagGroups={tagGroups}
          mitreisende={mitreisende}
          individuelleMitreisendeExtraOpen={individuelleMitreisendeExtraOpen}
          onIndividuelleMitreisendeExtraOpenChange={onIndividuelleMitreisendeExtraOpenChange}
        />
      )}
      {abschnitt(tf('bereichDetails'), <EquipmentDetailsFelder {...basis} mitAnschaffungsdatum={false} />)}
    </div>
  )
}
