'use client'

import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { ChevronRight, FileText, Lock, Package, Scale, Tag } from 'lucide-react'
import { BereichsDialog, BereichsZeile, Sprungmarken } from '@/components/bereichs-dialog'
import type { CategorySelectScrollTarget } from '@/components/category-select-grouped'
import {
  EquipmentDetailsFelder,
  EquipmentGegenstandFelder,
  EquipmentMengeFelder,
  EquipmentPackenFelder,
  type EquipmentFormCategory,
  type EquipmentFormTransport,
  type VerknuepfterGegenstand,
} from '@/components/equipment/equipment-item-form-fields'
import { useMengenRegelText } from '@/components/mengen-regel-editor'
import { Button } from '@/components/ui/button'
import { useEquipmentStatusLabel } from '@/hooks/use-equipment-labels'
import type { MainCategory } from '@/lib/db/types'
import {
  fehlendePflichtfelder,
  getEquipmentStatusFieldLocks,
  hasPauschaleForCategory,
  isAusgemustertStatus,
  type EquipmentFormValues,
  type EquipmentPflichtfeld,
  type MitreisendenZeile,
  type TagGroupForEquipment,
} from '@/lib/equipment-form'
import { formatDate, formatNumber } from '@/lib/i18n/format'
import type { TempPromotePrefillHint } from '@/lib/temp-promote-prefill'
import { cn, parseWeightInput } from '@/lib/utils'
import { useFeldFehler } from '@/components/ui/feld-fehler'

const BEREICHE = ['gegenstand', 'menge', 'packen', 'details'] as const
type Bereich = (typeof BEREICHE)[number]

export type EquipmentFormDialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Neue Gegenstände beginnen am Smartphone beim Namen statt in der Übersicht */
  neu?: boolean
  title: string
  description?: ReactNode
  value: EquipmentFormValues
  onChange: (next: EquipmentFormValues) => void
  idPrefix: string
  /** Wechselt mit dem bearbeiteten Eintrag; danach beginnt der Dialog wieder vorn. */
  sessionKey: string
  categories: EquipmentFormCategory[]
  mainCategories: MainCategory[]
  transportVehicles: EquipmentFormTransport[]
  tagGroups: TagGroupForEquipment[]
  mitreisende: MitreisendenZeile[]
  onSave: () => void | Promise<void>
  isSaving?: boolean
  saveLabel?: string
  categorySelectScrollTarget?: CategorySelectScrollTarget | null
  individuelleMitreisendeExtraOpen: boolean
  onIndividuelleMitreisendeExtraOpenChange: (open: boolean) => void
  ersetztDurch?: VerknuepfterGegenstand | null
  vorgaenger?: VerknuepfterGegenstand | null
  onOpenRelatedItem?: (id: string) => void
  /** Hinweise bei abweichenden Werten aus temporären Einträgen */
  prefillHints?: TempPromotePrefillHint[]
  /** Unter der Kategorie, z. B. Vorschlag oder ähnlicher Eintrag */
  kategorieHinweis?: ReactNode
  /** „Gepackt für“ wurde vorgeschlagen und sollte geprüft werden */
  gepacktFuerVorgeschlagen?: boolean
  angelegtHinweis?: string | null
  /** z. B. Ersetzen-Haken, unter „Gegenstand“ */
  gegenstandExtra?: ReactNode
  /** z. B. Entweder-oder, unter „Details“ */
  detailsExtra?: ReactNode
}

/**
 * Gemeinsamer Dialog zum Anlegen, Bearbeiten und Ersetzen von Ausrüstung (#572).
 * Form-State und Speichern liegen beim Aufrufer.
 */
export function EquipmentFormDialog({
  open,
  onOpenChange,
  neu = false,
  title,
  description,
  value,
  onChange,
  idPrefix,
  sessionKey,
  categories,
  mainCategories,
  transportVehicles,
  tagGroups,
  mitreisende,
  onSave,
  isSaving = false,
  saveLabel,
  categorySelectScrollTarget = null,
  individuelleMitreisendeExtraOpen,
  onIndividuelleMitreisendeExtraOpenChange,
  ersetztDurch,
  vorgaenger,
  onOpenRelatedItem,
  prefillHints,
  kategorieHinweis,
  gepacktFuerVorgeschlagen = false,
  angelegtHinweis,
  gegenstandExtra,
  detailsExtra,
}: EquipmentFormDialogProps) {
  const tf = useTranslations('equipment.form')
  const tc = useTranslations('common')
  const start: Bereich | null = neu ? 'gegenstand' : null
  const [aktiv, setAktiv] = useState<Bereich | null>(start)
  const sichtbar = aktiv ?? 'gegenstand'

  const { melde, leere, feld, meldung } = useFeldFehler<EquipmentPflichtfeld>()

  useEffect(() => {
    if (!open) return
    setAktiv(start)
    leere()
  }, [open, sessionKey, start, leere])

  const werte = useBereichsWerte({ value, categories, mainCategories, mitreisende })
  const gesperrt = getEquipmentStatusFieldLocks(value.status).gepacktFuerLocked
  const bereiche = [
    { id: 'gegenstand' as const, titel: tf('sectionItem'), icon: Package },
    { id: 'menge' as const, titel: tf('bereichMenge'), icon: Scale },
    { id: 'packen' as const, titel: tf('sectionPacken'), icon: gesperrt ? Lock : Tag },
    { id: 'details' as const, titel: tf('bereichDetails'), icon: FileText },
  ]
  const naechster = bereiche[BEREICHE.indexOf(sichtbar) + 1]

  const speichern = () => {
    // Pflichtfelder liegen alle unter „Gegenstand“
    const fehlt = fehlendePflichtfelder(value)
    if (fehlt.length > 0) {
      setAktiv('gegenstand')
      melde(Object.fromEntries(fehlt.map((f) => [f, tf(`validation.${f}`)])))
      return
    }
    void onSave()
  }

  const basis = { value, onChange, idPrefix, pflicht: { feld, meldung, leere } }
  const hinweis = (description || (prefillHints && prefillHints.length > 0)) && (
    <div className="space-y-2">
      {description && (
        <p className="rounded-lg bg-brand-muted px-3.5 py-3 text-sm">{description}</p>
      )}
      {prefillHints && prefillHints.length > 0 && <PrefillHinweise hints={prefillHints} />}
    </div>
  )

  // Alle Bereiche bleiben eingehängt: „Entweder-oder“ hält noch nicht gespeicherte Angaben selbst
  const bereich = (id: Bereich, inhalt: ReactNode) => (
    <div key={id} hidden={sichtbar !== id}>
      {inhalt}
    </div>
  )

  return (
    <BereichsDialog
      open={open}
      onOpenChange={onOpenChange}
      title={title}
      bereichTitel={
        sichtbar === 'menge' ? tf('mengeUndGewicht') : (bereiche.find((b) => b.id === sichtbar)?.titel ?? '')
      }
      aktiv={aktiv}
      onAktivChange={(id) => setAktiv(id as Bereich | null)}
      reihenfolge={BEREICHE}
      uebersicht={
        <div className="space-y-1">
          {hinweis && <div className="px-2 pb-2 md:hidden">{hinweis}</div>}
          {bereiche.map((b) => (
            <BereichsZeile
              key={b.id}
              icon={b.icon}
              titel={b.titel}
              wert={werte[b.id]}
              gewaehlt={sichtbar === b.id}
              onClick={() => setAktiv(b.id)}
            />
          ))}
        </div>
      }
      sprungmarken={<Sprungmarken bereiche={bereiche} aktiv={aktiv} onWechsel={setAktiv} />}
      fuss={
        <div className="flex gap-2">
          <Button
            type="button"
            variant="outline"
            className="h-11"
            onClick={() => onOpenChange(false)}
            disabled={isSaving}
          >
            {tc('cancel')}
          </Button>
          <Button type="button" className="h-11 flex-1" onClick={speichern} disabled={isSaving}>
            {isSaving ? tc('saving') : (saveLabel ?? tc('save'))}
          </Button>
        </div>
      }
    >
      {bereich(
        'gegenstand',
        <div className="space-y-5">
          {hinweis}
          <EquipmentGegenstandFelder
            {...basis}
            categories={categories}
            mainCategories={mainCategories}
            transportVehicles={transportVehicles}
            categorySelectScrollTarget={categorySelectScrollTarget}
            kategorieHinweis={kategorieHinweis}
            ersetztDurch={ersetztDurch}
            vorgaenger={vorgaenger}
            onOpenRelatedItem={onOpenRelatedItem}
          />
          {gegenstandExtra}
        </div>
      )}
      {bereich(
        'menge',
        <EquipmentMengeFelder
          key={sessionKey}
          {...basis}
          categories={categories}
          mainCategories={mainCategories}
        />
      )}
      {bereich(
        'packen',
        <EquipmentPackenFelder
          {...basis}
          tagGroups={tagGroups}
          mitreisende={mitreisende}
          individuelleMitreisendeExtraOpen={individuelleMitreisendeExtraOpen}
          onIndividuelleMitreisendeExtraOpenChange={onIndividuelleMitreisendeExtraOpenChange}
          gepacktFuerHinweis={
            gepacktFuerVorgeschlagen && (
              <p className="text-sm text-muted-foreground">{tf('gepacktFuerVorschlag')}</p>
            )
          }
        />
      )}
      {bereich(
        'details',
        <EquipmentDetailsFelder {...basis} angelegtHinweis={angelegtHinweis} extra={detailsExtra} />
      )}
      {neu && naechster && (
        <Button
          type="button"
          variant="outline"
          className="mt-6 h-11 w-full md:hidden"
          onClick={() => setAktiv(naechster.id)}
        >
          {tf('weiterZu', { bereich: naechster.titel })}
          <ChevronRight className="ml-1.5 h-4 w-4" />
        </Button>
      )}
    </BereichsDialog>
  )
}

/** Aktuelle Werte je Bereich, so wie sie in der Übersicht stehen. */
function useBereichsWerte({
  value,
  categories,
  mainCategories,
  mitreisende,
}: Pick<EquipmentFormDialogProps, 'value' | 'categories' | 'mainCategories' | 'mitreisende'>): Record<
  Bereich,
  string
> {
  const tf = useTranslations('equipment.form')
  const tmt = useTranslations('equipment.mitreisendenTyp')
  const statusLabel = useEquipmentStatusLabel()
  const regelText = useMengenRegelText()

  return useMemo(() => {
    const text = (...teile: (string | false | null | undefined)[]) => teile.filter(Boolean).join(', ')
    const kategorie = categories.find((c) => c.id === value.kategorie_id)?.titel
    const locks = getEquipmentStatusFieldLocks(value.status)
    const inPauschale =
      value.in_pauschale_inbegriffen &&
      hasPauschaleForCategory(value.kategorie_id, categories, mainCategories)
    const personen = value.standard_mitreisende
      .map((id) => mitreisende.find((m) => m.id === id)?.name)
      .filter(Boolean)
    const gewicht = parseWeightInput(value.einzelgewicht)
    const links = value.links.filter((l) => l.url.trim()).length

    return {
      gegenstand: text(kategorie, statusLabel(value.status)),
      menge: text(
        value.mengenregel
          ? regelText(value.mengenregel)
          : tf('stueckKurz', { count: parseInt(value.standard_anzahl) || 1 }),
        inPauschale
          ? tf('imPauschalgewicht')
          : gewicht !== null && gewicht > 0 && tf('gewichtJe', { gewicht: formatNumber(gewicht, { maximumFractionDigits: 3 }) })
      ),
      packen: locks.gepacktFuerLocked
        ? isAusgemustertStatus(value.status)
          ? tf('packenAusgemustert')
          : tf('packenFest')
        : text(
            value.mitreisenden_typ === 'ausgewaehlte' && personen.length > 0
              ? personen.join(', ')
              : tmt(`${value.mitreisenden_typ}.title`),
            value.is_standard && tf('standardKurz')
          ),
      details:
        text(
          value.details.trim().split('\n')[0],
          links > 0 && tf('linksKurz', { count: links }),
          value.anschaffungsdatum && tf('gekauft', { datum: formatDate(value.anschaffungsdatum) })
        ) || tf('nochLeer'),
    }
  }, [value, categories, mainCategories, mitreisende, tf, tmt, statusLabel, regelText])
}

function PrefillHinweise({ hints }: { hints: TempPromotePrefillHint[] }) {
  const t = useTranslations('equipment.addDialog')
  const tf = useTranslations('equipment.form')
  const feldName = (field: TempPromotePrefillHint['field']) => {
    switch (field) {
      case 'kategorie_id':
        return tf('kategorieShort')
      case 'transport_id':
        return tf('transport')
      case 'einzelgewicht':
        return tf('gewicht')
      case 'standard_anzahl':
        return tf('anzahl')
      default:
        return field
    }
  }
  return (
    <div
      className={cn(
        'rounded-lg border border-amber-600/30 bg-amber-50 px-3.5 py-3 text-sm text-amber-900',
        'dark:bg-amber-950/40 dark:text-amber-100'
      )}
      role="status"
    >
      <p className="font-medium">{t('prefillTitle')}</p>
      <p className="mb-1.5">{t('prefillHint')}</p>
      <ul className="list-disc space-y-0.5 pl-4">
        {hints.map((h) => (
          <li key={h.field}>
            {t.rich('hintLine', {
              field: feldName(h.field),
              message: h.message,
              strong: (chunks) => <span className="font-medium">{chunks}</span>,
            })}
          </li>
        ))}
      </ul>
    </div>
  )
}
