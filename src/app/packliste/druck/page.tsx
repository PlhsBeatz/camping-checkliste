'use client'

import { useTranslations } from 'next-intl'
/**
 * Druckansicht der Packliste (#257, #325): /packliste/druck?urlaub=<id>
 * Ohne App-Menü (bewusste Ausnahme wie Login) – Optionen mit Live-Vorschau,
 * Browser-Druck bzw. „Als PDF speichern“.
 */
import { Suspense, useMemo } from 'react'
import { useSearchParams } from 'next/navigation'
import { useQuery } from '@tanstack/react-query'
import { BrandSpinner } from '@/components/brand-spinner'
import { ListSkeleton } from '@/components/list-skeleton'
import { PrintDocumentView } from '@/components/print-document-view'
import {
  PrintControls,
  PrintLayoutFields,
  PrintSelect,
  PrintSwitch,
} from '@/components/print-controls'
import {
  useEquipmentItemsQuery,
  useMitreisendeQuery,
  useVacationsQuery,
} from '@/hooks/use-stammdaten-queries'
import { usePrintPresets } from '@/hooks/use-print-presets'
import { fetchApiData } from '@/lib/api-query'
import {
  BUILTIN_PACKLISTE_PRESETS,
  DEFAULT_PACKLISTE_PRINT_OPTIONS,
  buildPacklistePrint,
  type PacklistePrintLabels,
  packlisteGruppen,
  packlistePersonen,
  type AbreisetagMode,
  type PacklisteGroupBy,
} from '@/lib/packliste-print'
import type { PackingItem } from '@/lib/db/types'

const ALLE = '__alle__'

function DruckInner() {
  const t = useTranslations('packliste.druck')
  const tp = useTranslations('print')
  const tpl = useTranslations('packliste')
  const vacationId = useSearchParams().get('urlaub')
  const vacationsQuery = useVacationsQuery()
  const mitreisendeQuery = useMitreisendeQuery()
  const equipmentQuery = useEquipmentItemsQuery()
  const vacation = vacationsQuery.data?.find((v) => v.id === vacationId) ?? null
  const presets = usePrintPresets(
    'packliste',
    DEFAULT_PACKLISTE_PRINT_OPTIONS,
    BUILTIN_PACKLISTE_PRESETS
  )
  const o = presets.options

  const itemsQuery = useQuery({
    queryKey: ['packing-items', 'druck', vacationId],
    queryFn: () =>
      fetchApiData<PackingItem[]>(
        `/api/packing-items?vacationId=${encodeURIComponent(vacationId ?? '')}`,
        { cache: 'no-store' }
      ),
    enabled: Boolean(vacationId),
  })
  const items = itemsQuery.data

  const personGruppe = useMemo(
    () => new Map((mitreisendeQuery.data ?? []).map((m) => [m.id, m.gruppe_id ?? null])),
    [mitreisendeQuery.data]
  )
  const gruppenNamen = useMemo(() => {
    const m = new Map<string, string>()
    for (const p of mitreisendeQuery.data ?? []) {
      if (p.gruppe_id && p.gruppe_name) m.set(p.gruppe_id, p.gruppe_name)
    }
    return m
  }, [mitreisendeQuery.data])
  const personen = useMemo(() => (items ? packlistePersonen(items) : []), [items])
  const gruppen = useMemo(
    () => (items ? packlisteGruppen(items, personGruppe, gruppenNamen, t('gruppeFallback')) : []),
    [items, personGruppe, gruppenNamen, t]
  )
  // Gespeicherte Filter auf Personen/Gruppen anderer Urlaube ignorieren
  const personId = o.personId && personen.some((p) => p.id === o.personId) ? o.personId : null
  const gruppeId =
    gruppen.length > 1 && o.gruppeId && gruppen.some((g) => g.id === o.gruppeId) ? o.gruppeId : null

  const festInstalliert = useMemo(
    () => (equipmentQuery.data ?? []).filter((e) => e.status?.trim() === 'Fest Installiert'),
    [equipmentQuery.data]
  )

  const labels = useMemo<PacklistePrintLabels>(
    () => ({
      abreisetag: t('section.abreisetag'),
      gemeinsam: t('section.gemeinsam'),
      festInstalliert: t('section.festInstalliert'),
      ohneTransport: t('section.ohneTransport'),
      sonstiges: tpl('sonstiges'),
    }),
    [t, tpl]
  )

  const doc = useMemo(
    () =>
      vacation && items
        ? buildPacklistePrint(
            vacation,
            items,
            { ...o, personId, gruppeId },
            { personGruppe, festInstalliert, labels }
          )
        : null,
    [vacation, items, o, personId, gruppeId, personGruppe, festInstalliert, labels]
  )

  const backHref = vacationId
    ? `/packliste?vacation=${encodeURIComponent(vacationId)}`
    : '/packliste'

  let content: React.ReactNode
  if (!vacationId) {
    content = <p className="text-sm text-muted-foreground">{t('keineAuswahl')}</p>
  } else if (itemsQuery.isError || (vacationsQuery.isFetched && !vacation)) {
    content = <p className="text-sm text-destructive">{t('loadFailed')}</p>
  } else if (!doc) {
    content = <ListSkeleton rows={8} label={t('loading')} />
  } else {
    content = (
      <PrintDocumentView
        doc={doc}
        layout={o}
        emptyText={doc.total === 0 ? t('leer') : t('allesGepackt')}
      />
    )
  }

  return (
    <main className="min-h-dvh bg-background print:bg-white">
      <div className="mx-auto max-w-4xl px-4 py-4 space-y-6 print:p-0 print:max-w-none">
        <PrintControls
          backHref={backHref}
          backLabel={t('back')}
          presets={presets.presets}
          activePresetId={presets.activePresetId}
          onApplyPreset={presets.applyPreset}
          onSavePreset={presets.savePreset}
          onDeletePreset={presets.deletePreset}
          canPrint={Boolean(doc)}
        >
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <PrintSelect<PacklisteGroupBy>
              id="print-group"
              label={t('groupBy')}
              value={o.groupBy}
              onChange={(groupBy) => presets.setOptions({ groupBy })}
              options={[
                { value: 'kategorie', label: t('groupByOption.kategorie') },
                { value: 'transport', label: t('groupByOption.transport') },
                { value: 'person', label: t('groupByOption.person') },
              ]}
            />
            <PrintSelect
              id="print-person"
              label={t('mitreisende')}
              value={personId ?? ALLE}
              onChange={(v) => presets.setOptions({ personId: v === ALLE ? null : v })}
              options={[
                { value: ALLE, label: t('alle') },
                ...personen.map((p) => ({ value: p.id, label: p.name })),
              ]}
            />
            {gruppen.length > 1 && (
              <PrintSelect
                id="print-gruppe"
                label={t('gruppe')}
                value={gruppeId ?? ALLE}
                onChange={(v) => presets.setOptions({ gruppeId: v === ALLE ? null : v })}
                options={[
                  { value: ALLE, label: t('alleGruppen') },
                  ...gruppen.map((g) => ({ value: g.id, label: g.name })),
                ]}
              />
            )}
            <PrintSelect<AbreisetagMode>
              id="print-abreise"
              label={t('abreisetag')}
              value={o.abreisetag}
              onChange={(abreisetag) => presets.setOptions({ abreisetag })}
              options={[
                { value: 'abschnitt', label: t('abreisetagOption.abschnitt') },
                { value: 'gemischt', label: t('abreisetagOption.gemischt') },
                { value: 'nur', label: t('abreisetagOption.nur') },
              ]}
            />
          </div>
          <div className="flex flex-wrap gap-x-6 gap-y-2">
            <PrintSwitch
              id="print-open"
              label={tp('onlyOpen')}
              checked={o.onlyOpen}
              onChange={(onlyOpen) => presets.setOptions({ onlyOpen })}
            />
            <PrintSwitch
              id="print-immer"
              label={t('hideImmerGepackt')}
              checked={o.hideImmerGepackt}
              onChange={(hideImmerGepackt) => presets.setOptions({ hideImmerGepackt })}
            />
            <PrintSwitch
              id="print-fest"
              label={t('showFestInstalliert')}
              checked={o.showFestInstalliert}
              onChange={(showFestInstalliert) => presets.setOptions({ showFestInstalliert })}
            />
          </div>
          <PrintLayoutFields
            layout={o}
            onChange={presets.setOptions}
            showPersonCheckboxes={o.groupBy !== 'person'}
          />
        </PrintControls>

        <div className="rounded-xl border border-subtle bg-card p-4 sm:p-6 shadow-sm print:border-0 print:shadow-none print:p-0">
          {content}
        </div>
      </div>
    </main>
  )
}

export default function PacklisteDruckPage() {
  const tp = useTranslations('print')
  return (
    <Suspense fallback={<BrandSpinner label={tp('pageLoading')} />}>
      <DruckInner />
    </Suspense>
  )
}
