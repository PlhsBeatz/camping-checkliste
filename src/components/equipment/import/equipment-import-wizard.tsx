'use client'

/**
 * Ausrüstungsimport (#324) als eigenständiger Assistent – heute aus Ausrüstung → ⋮,
 * später auch im Onboarding eines neuen Tenants nutzbar (funktioniert mit leeren Stammdaten).
 *
 * Wege: Excel-Datei, Einfügen aus Excel/Google Sheets (Tab-getrennt), CSV.
 * Weg A: eigene Liste → Spalten-/Wertezuordnung (als Profil gemerkt) → Vorschau.
 * Weg B: Vorlage aus den Stammdaten → Re-Import ohne Zuordnung.
 * Parsen, Zuordnen, Prüfen im Browser; der Server legt alles in einem D1-Batch an.
 */
import { useMemo, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, CheckCircle2, ClipboardPaste, Download, FileSpreadsheet, Undo2 } from 'lucide-react'
import { toast } from 'sonner'
import { ResponsiveModal } from '@/components/ui/responsive-modal'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { ImportMappingStep } from '@/components/equipment/import/import-mapping-step'
import {
  useCategoriesQuery,
  useEquipmentItemsQuery,
  useMainCategoriesQuery,
  useMitreisendeQuery,
  useTagsQuery,
  useTransportVehiclesQuery,
} from '@/hooks/use-stammdaten-queries'
import { useImportProfiles } from '@/hooks/use-import-profiles'
import { fetchApiData } from '@/lib/api-query'
import { queryKeys } from '@/lib/query-keys'
import {
  DUPLICATE_MODE_LABELS,
  EMPTY_VALUE_MAPS,
  IMPORT_MAX_ROWS,
  completeValueMaps,
  decodeCsvBytes,
  decodeTarget,
  detectDelimiter,
  draftToTemplateRow,
  encodeTarget,
  guessColumnTargets,
  headerSignature,
  mappedFields,
  parseDelimited,
  resolveImport,
  templateTargets,
  toDraftRows,
  type ColumnTarget,
  type DraftRow,
  type ImportLogEntry,
  type ImportResult,
  type UndoResult,
  type DuplicateMode,
  type ParsedTable,
  type PreviewRow,
  type ValueMaps,
} from '@/lib/equipment-import'
import { cn } from '@/lib/utils'
import { formatDateTime } from '@/lib/i18n/format'

type Step = 'source' | 'mapping' | 'preview' | 'done'

type Props = {
  open: boolean
  onOpenChange: (open: boolean) => void
  onImported?: () => void
}

const MAX_FILE_BYTES = 5 * 1024 * 1024
const PREVIEW_LIMIT = 200
const importsKey = ['equipment-import', 'log'] as const

function downloadBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

const STATE_LABEL: Record<PreviewRow['state'], string> = {
  new: 'Neu',
  update: 'Aktualisieren',
  skip: 'Übersprungen',
  error: 'Fehler',
}
const STATE_CLASS: Record<PreviewRow['state'], string> = {
  new: 'bg-primary/10 text-primary',
  update: 'bg-accent-orange/15 text-accent-orange',
  skip: 'bg-muted text-muted-foreground',
  error: 'bg-destructive/10 text-destructive-text',
}

export function EquipmentImportWizard({ open, onOpenChange, onImported }: Props) {
  const queryClient = useQueryClient()
  const profiles = useImportProfiles()
  const categoriesQuery = useCategoriesQuery()
  const mainCategoriesQuery = useMainCategoriesQuery()
  const transportsQuery = useTransportVehiclesQuery()
  const tagsQuery = useTagsQuery()
  const mitreisendeQuery = useMitreisendeQuery()
  const equipmentQuery = useEquipmentItemsQuery()
  const importsQuery = useQuery({
    queryKey: importsKey,
    queryFn: () => fetchApiData<ImportLogEntry[]>('/api/equipment-items/import', { cache: 'no-store' }),
    enabled: open,
  })

  const [step, setStep] = useState<Step>('source')
  const [quelle, setQuelle] = useState('')
  const [table, setTable] = useState<ParsedTable | null>(null)
  const [isTemplate, setIsTemplate] = useState(false)
  const [targets, setTargets] = useState<ColumnTarget[]>([])
  const [rows, setRows] = useState<DraftRow[]>([])
  const [mapsState, setMapsState] = useState<ValueMaps>(EMPTY_VALUE_MAPS)
  const [rememberProfile, setRememberProfile] = useState(true)
  const [duplicateMode, setDuplicateMode] = useState<DuplicateMode>('skip')
  const [rowModes, setRowModes] = useState<Record<number, DuplicateMode>>({})
  const [createMissingTags, setCreateMissingTags] = useState(true)
  const [onlyProblems, setOnlyProblems] = useState(false)
  const [pasteOpen, setPasteOpen] = useState(false)
  const [pasteText, setPasteText] = useState('')
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<ImportResult | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  const stamm = useMemo(
    () => ({
      kategorien: (categoriesQuery.data ?? []).map((k) => ({
        id: k.id,
        titel: k.titel,
        hauptkategorie_id: k.hauptkategorie_id,
        hauptkategorie_titel: k.hauptkategorie_titel ?? '',
      })),
      hauptkategorien: (mainCategoriesQuery.data ?? []).map((h) => ({ id: h.id, name: h.titel })),
      transports: (transportsQuery.data ?? []).map((t) => ({ id: t.id, name: t.name, fahrzeugtyp: t.fahrzeugtyp })),
      tags: (tagsQuery.data ?? []).map((t) => ({ id: t.id, name: t.titel })),
      mitreisende: (mitreisendeQuery.data ?? []).map((m) => ({ id: m.id, name: m.name })),
      existing: (equipmentQuery.data ?? []).map((e) => ({ id: e.id, was: e.was, kategorie_id: e.kategorie_id })),
    }),
    [
      categoriesQuery.data,
      mainCategoriesQuery.data,
      transportsQuery.data,
      tagsQuery.data,
      mitreisendeQuery.data,
      equipmentQuery.data,
    ]
  )

  // Wertezuordnung immer vollständig (neue Werte nach Korrekturen automatisch vorbelegt)
  const maps = useMemo(() => completeValueMaps(rows, mapsState, stamm), [rows, mapsState, stamm])
  const fields = useMemo(() => mappedFields(targets), [targets])

  const resolved = useMemo(
    () =>
      step === 'preview' || step === 'mapping'
        ? resolveImport(rows, maps, {
            ...stamm,
            fields,
            createMissingTags,
            duplicateMode,
            rowModes,
          }, quelle)
        : null,
    [step, rows, maps, stamm, fields, createMissingTags, duplicateMode, rowModes, quelle]
  )

  const reset = () => {
    setStep('source')
    setTable(null)
    setRows([])
    setTargets([])
    setMapsState(EMPTY_VALUE_MAPS)
    setRowModes({})
    setResult(null)
    setPasteText('')
    setPasteOpen(false)
    setIsTemplate(false)
  }

  const close = (next: boolean) => {
    if (!next) reset()
    onOpenChange(next)
  }

  const startWith = (t: ParsedTable, source: string, template: boolean) => {
    if (t.rows.length === 0) {
      toast.error('Keine Datenzeilen gefunden – erste Zeile muss die Überschriften enthalten.')
      return
    }
    if (t.rows.length > IMPORT_MAX_ROWS) {
      toast.warning(`Nur die ersten ${IMPORT_MAX_ROWS} Zeilen werden übernommen.`)
    }
    setTable(t)
    setQuelle(source)
    setIsTemplate(template)
    let nextTargets: ColumnTarget[]
    let nextMaps = EMPTY_VALUE_MAPS
    if (template) {
      nextTargets = templateTargets(t.headers, stamm.mitreisende)
    } else {
      const profile = profiles.load(headerSignature(t.headers))
      nextTargets =
        profile && profile.targets.length === t.headers.length
          ? profile.targets.map(decodeTarget)
          : guessColumnTargets(t.headers, stamm.mitreisende)
      if (profile) {
        nextMaps = profile.maps
        toast.message('Gespeicherte Zuordnung für diese Spalten übernommen')
      }
    }
    setTargets(nextTargets)
    setMapsState(nextMaps)
    setRows(toDraftRows(t, nextTargets))
    setStep(template ? 'preview' : 'mapping')
  }

  const onFile = async (file: File | undefined) => {
    if (!file) return
    if (file.size > MAX_FILE_BYTES) {
      toast.error('Datei zu groß (max. 5 MB)')
      return
    }
    setBusy(true)
    try {
      const buffer = await file.arrayBuffer()
      if (/\.xlsx$/i.test(file.name)) {
        const { readXlsx } = await import('@/lib/equipment-import-xlsx')
        const r = await readXlsx(buffer)
        startWith(r.table, file.name, r.isTemplate)
      } else if (/\.xls$/i.test(file.name)) {
        toast.error('Altes .xls-Format – bitte in Excel als .xlsx speichern.')
      } else {
        const text = decodeCsvBytes(buffer)
        startWith(parseDelimited(text), file.name, false)
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Datei konnte nicht gelesen werden')
    } finally {
      setBusy(false)
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  const onPaste = () => {
    const text = pasteText.trim()
    if (!text) return
    startWith(parseDelimited(text, detectDelimiter(text)), 'Eingefügt', false)
  }

  const downloadTemplate = async (prefill: boolean) => {
    setBusy(true)
    try {
      const { buildTemplate } = await import('@/lib/equipment-import-xlsx')
      const blob = await buildTemplate(
        {
          hauptkategorien: [...new Set(stamm.hauptkategorien.map((h) => h.name))],
          kategorien: [...new Set(stamm.kategorien.map((k) => k.titel))],
          transports: stamm.transports.map((t) => t.name),
          tags: stamm.tags.map((t) => t.name),
          mitreisende: stamm.mitreisende,
        },
        prefill ? rows.map((r) => draftToTemplateRow(r, maps, stamm)) : []
      )
      downloadBlob(blob, prefill ? 'CampCheck-Ausruestung-vorbefuellt.xlsx' : 'CampCheck-Ausruestung-Vorlage.xlsx')
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Vorlage konnte nicht erstellt werden')
    } finally {
      setBusy(false)
    }
  }

  const goPreview = () => {
    if (table && rememberProfile && !isTemplate) {
      profiles.save(headerSignature(table.headers), targets.map(encodeTarget), maps)
    }
    setStep('preview')
  }

  const changeTargets = (t: ColumnTarget[]) => {
    setTargets(t)
    if (table) setRows(toDraftRows(table, t))
  }

  const editRow = (line: number, patch: Partial<DraftRow>) =>
    setRows((rs) => rs.map((r) => (r.line === line ? { ...r, ...patch } : r)))

  const invalidateStamm = () =>
    Promise.all(
      [
        queryKeys.equipment.list,
        queryKeys.categories.list,
        queryKeys.mainCategories.list,
        queryKeys.transportVehicles.all,
        queryKeys.tags.list,
        queryKeys.tagKategorien.list,
        importsKey,
      ].map((queryKey) => queryClient.invalidateQueries({ queryKey }))
    )

  const runImport = async () => {
    if (!resolved) return
    setBusy(true)
    try {
      const res = await fetchApiData<ImportResult>('/api/equipment-items/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(resolved.payload),
      })
      setResult(res)
      setStep('done')
      await invalidateStamm()
      onImported?.()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Import fehlgeschlagen')
    } finally {
      setBusy(false)
    }
  }

  const undo = async (importId: string) => {
    setBusy(true)
    try {
      const r = await fetchApiData<UndoResult>(`/api/equipment-items/import/${encodeURIComponent(importId)}/undo`, {
        method: 'POST',
      })
      toast.success(
        `Import rückgängig gemacht: ${r.deleted} entfernt, ${r.restored} zurückgesetzt` +
          (r.keptInUse > 0 ? ` – ${r.keptInUse} stehen schon auf Packlisten und bleiben` : '')
      )
      await invalidateStamm()
      onImported?.()
      if (result?.importId === importId) close(false)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Rückgängig fehlgeschlagen')
    } finally {
      setBusy(false)
    }
  }

  const preview = resolved?.preview ?? []
  const counts = {
    new: preview.filter((p) => p.state === 'new').length,
    update: preview.filter((p) => p.state === 'update').length,
    skip: preview.filter((p) => p.state === 'skip').length,
    error: preview.filter((p) => p.state === 'error').length,
    dup: preview.filter((p) => p.duplicateOf).length,
  }
  const payload = resolved?.payload
  const structureParts = payload
    ? [
        [payload.newHauptkategorien.length, 'Hauptkategorie', 'Hauptkategorien'],
        [payload.newKategorien.length, 'Kategorie', 'Kategorien'],
        [payload.newTransportmittel.length, 'Transportmittel', 'Transportmittel'],
        [payload.newTags.length, 'Tag', 'Tags'],
      ]
        .filter(([n]) => Number(n) > 0)
        .map(([n, s, p]) => `${n} ${n === 1 ? s : p}`)
    : []
  const rowByLine = new Map(rows.map((r) => [r.line, r]))
  const visiblePreview = (onlyProblems
    ? preview.filter((p) => p.state === 'error' || p.duplicateOf || p.warnings.length > 0)
    : preview
  ).slice(0, PREVIEW_LIMIT)

  const title =
    step === 'source'
      ? 'Ausrüstung importieren'
      : step === 'mapping'
        ? 'Zuordnung'
        : step === 'preview'
          ? 'Vorschau'
          : 'Import abgeschlossen'

  return (
    <ResponsiveModal
      open={open}
      onOpenChange={close}
      title={title}
      description={quelle && step !== 'source' ? `Quelle: ${quelle}` : undefined}
      contentClassName="sm:max-w-4xl"
    >
      {step === 'source' && (
        <div className="space-y-5">
          <div className="grid gap-3 sm:grid-cols-3">
            <button
              type="button"
              className="rounded-xl border border-subtle p-4 text-left hover:bg-muted transition-colors disabled:opacity-50"
              onClick={() => fileRef.current?.click()}
              disabled={busy}
            >
              <FileSpreadsheet className="h-5 w-5 text-primary mb-2" aria-hidden />
              <span className="block font-medium text-sm">Excel-Datei wählen</span>
              <span className="block text-xs text-muted-foreground">.xlsx, auch CSV</span>
            </button>
            <button
              type="button"
              className={cn(
                'rounded-xl border border-subtle p-4 text-left hover:bg-muted transition-colors',
                pasteOpen && 'ring-1 ring-primary/30'
              )}
              onClick={() => setPasteOpen((v) => !v)}
              aria-expanded={pasteOpen}
            >
              <ClipboardPaste className="h-5 w-5 text-primary mb-2" aria-hidden />
              <span className="block font-medium text-sm">Einfügen</span>
              <span className="block text-xs text-muted-foreground">aus Excel oder Google Sheets kopiert</span>
            </button>
            <button
              type="button"
              className="rounded-xl border border-subtle p-4 text-left hover:bg-muted transition-colors disabled:opacity-50"
              onClick={() => void downloadTemplate(false)}
              disabled={busy}
            >
              <Download className="h-5 w-5 text-primary mb-2" aria-hidden />
              <span className="block font-medium text-sm">Vorlage herunterladen</span>
              <span className="block text-xs text-muted-foreground">mit Auswahllisten deiner Stammdaten</span>
            </button>
          </div>
          <input
            ref={fileRef}
            type="file"
            accept=".xlsx,.csv,.tsv,.txt,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            className="sr-only"
            tabIndex={-1}
            aria-hidden
            onChange={(e) => void onFile(e.target.files?.[0])}
          />
          {pasteOpen && (
            <div className="space-y-2">
              <Label htmlFor="import-paste">Zellen inkl. Überschriftenzeile markieren, kopieren und hier einfügen</Label>
              <Textarea
                id="import-paste"
                rows={6}
                value={pasteText}
                onChange={(e) => setPasteText(e.target.value)}
                placeholder={'Gegenstand\tKategorie\tGewicht\nTopf\tKüche\t0,8'}
                className="font-mono text-xs"
              />
              <Button type="button" onClick={onPaste} disabled={!pasteText.trim()}>
                Übernehmen
              </Button>
            </div>
          )}
          <p className="text-xs text-muted-foreground">
            Die ausgefüllte Vorlage wird beim Import ohne Zuordnung erkannt. Fehlende Kategorien,
            Transportmittel und Tags werden angelegt. Max. {IMPORT_MAX_ROWS} Zeilen je Import.
          </p>

          {(importsQuery.data?.length ?? 0) > 0 && (
            <section className="space-y-2">
              <h3 className="text-sm font-semibold text-brand-heading">Letzte Importe</h3>
              <ul className="space-y-1.5">
                {importsQuery.data!.slice(0, 5).map((imp) => (
                  <li
                    key={imp.id}
                    className="flex items-center gap-3 rounded-xl border border-subtle px-3 py-2 text-sm"
                  >
                    <span className="min-w-0 flex-1 truncate">
                      {formatDateTime(new Date(`${imp.created_at.replace(' ', 'T')}Z`), {
                        dateStyle: 'short',
                        timeStyle: 'short',
                      })}
                      {imp.quelle ? ` · ${imp.quelle}` : ''} · {imp.anzahl_neu} neu
                      {imp.anzahl_aktualisiert > 0 ? `, ${imp.anzahl_aktualisiert} aktualisiert` : ''}
                    </span>
                    {imp.rueckgaengig_am ? (
                      <span className="text-xs text-muted-foreground">rückgängig gemacht</span>
                    ) : (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={busy}
                        onClick={() => void undo(imp.id)}
                      >
                        <Undo2 className="h-4 w-4 mr-1.5" aria-hidden />
                        Rückgängig
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}

      {step === 'mapping' && table && (
        <div className="space-y-5">
          <ImportMappingStep
            table={table}
            targets={targets}
            onTargetsChange={changeTargets}
            rows={rows}
            maps={maps}
            onMapsChange={setMapsState}
            kategorien={stamm.kategorien}
            hauptkategorien={stamm.hauptkategorien}
            transports={stamm.transports}
            mitreisende={stamm.mitreisende}
          />
          <div className="flex items-center gap-2">
            <Checkbox
              id="import-remember"
              checked={rememberProfile}
              onCheckedChange={(v) => setRememberProfile(Boolean(v))}
            />
            <Label htmlFor="import-remember" className="text-sm font-normal">
              Zuordnung für Dateien mit diesen Spalten merken
            </Label>
          </div>
          <div className="flex flex-wrap gap-2 justify-between">
            <Button type="button" variant="ghost" onClick={reset}>
              Zurück
            </Button>
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="outline" disabled={busy} onClick={() => void downloadTemplate(true)}>
                <Download className="h-4 w-4 mr-2" aria-hidden />
                In Vorlage übernehmen
              </Button>
              <Button type="button" onClick={goPreview} disabled={!fields.has('was')}>
                Weiter zur Vorschau
              </Button>
            </div>
          </div>
        </div>
      )}

      {step === 'preview' && resolved && (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2 text-xs">
            {(['new', 'update', 'skip', 'error'] as const).map((s) => (
              <span key={s} className={cn('rounded-full px-2.5 py-1 font-medium', STATE_CLASS[s])}>
                {counts[s]} {STATE_LABEL[s]}
              </span>
            ))}
          </div>
          {structureParts.length > 0 && (
            <p className="text-sm">
              Wird neu angelegt: <strong>{structureParts.join(', ')}</strong>
              {payload!.newTransportmittel.length > 0 && (
                <span className="block text-xs text-muted-foreground">
                  Neue Transportmittel bekommen Platzhalter-Gewichte – bitte danach in den Stammdaten ergänzen.
                </span>
              )}
            </p>
          )}

          <div className="flex flex-wrap items-end gap-x-6 gap-y-3">
            {counts.dup > 0 && (
              <div className="space-y-1">
                <Label htmlFor="import-dup" className="text-xs text-muted-foreground">
                  Bereits vorhanden ({counts.dup})
                </Label>
                <Select value={duplicateMode} onValueChange={(v) => setDuplicateMode(v as DuplicateMode)}>
                  <SelectTrigger id="import-dup" className="h-9 w-44">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {(Object.keys(DUPLICATE_MODE_LABELS) as DuplicateMode[]).map((m) => (
                      <SelectItem key={m} value={m}>
                        {DUPLICATE_MODE_LABELS[m]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
            {fields.has('tags') && (
              <div className="flex items-center gap-2 pb-2">
                <Checkbox
                  id="import-tags"
                  checked={createMissingTags}
                  onCheckedChange={(v) => setCreateMissingTags(Boolean(v))}
                />
                <Label htmlFor="import-tags" className="text-sm font-normal">
                  Fehlende Tags anlegen
                </Label>
              </div>
            )}
            <div className="flex items-center gap-2 pb-2">
              <Checkbox
                id="import-problems"
                checked={onlyProblems}
                onCheckedChange={(v) => setOnlyProblems(Boolean(v))}
              />
              <Label htmlFor="import-problems" className="text-sm font-normal">
                Nur Zeilen mit Hinweisen
              </Label>
            </div>
          </div>

          <div className="overflow-x-auto rounded-xl border border-subtle" role="region" aria-label="Vorschau" tabIndex={0}>
            <table className="w-full text-sm">
              <thead className="bg-muted/50 text-xs text-muted-foreground">
                <tr>
                  <th className="px-2 py-2 text-left font-medium w-10">Z.</th>
                  <th className="px-2 py-2 text-left font-medium">Status</th>
                  <th className="px-2 py-2 text-left font-medium min-w-[12rem]">Gegenstand</th>
                  <th className="px-2 py-2 text-left font-medium min-w-[10rem]">Kategorie</th>
                  <th className="px-2 py-2 text-left font-medium w-24">Gewicht</th>
                  <th className="px-2 py-2 text-left font-medium w-20">Anzahl</th>
                  <th className="px-2 py-2 text-left font-medium min-w-[12rem]">Hinweise</th>
                </tr>
              </thead>
              <tbody>
                {visiblePreview.map((p) => {
                  const r = rowByLine.get(p.line)!
                  return (
                    <tr key={p.line} className="border-t border-subtle align-top">
                      <td className="px-2 py-1.5 tabular-nums text-muted-foreground">{p.line}</td>
                      <td className="px-2 py-1.5">
                        {p.duplicateOf ? (
                          <Select
                            value={rowModes[p.line] ?? duplicateMode}
                            onValueChange={(v) => setRowModes((m) => ({ ...m, [p.line]: v as DuplicateMode }))}
                          >
                            <SelectTrigger className="h-8 w-36 text-xs" aria-label={`Dublette in Zeile ${p.line}`}>
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              {(Object.keys(DUPLICATE_MODE_LABELS) as DuplicateMode[]).map((m) => (
                                <SelectItem key={m} value={m}>
                                  {DUPLICATE_MODE_LABELS[m]}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        ) : (
                          <span className={cn('rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap', STATE_CLASS[p.state])}>
                            {STATE_LABEL[p.state]}
                          </span>
                        )}
                      </td>
                      <td className="px-2 py-1.5">
                        <Input
                          className="h-8"
                          value={r.was}
                          onChange={(e) => editRow(p.line, { was: e.target.value })}
                          aria-label={`Gegenstand, Zeile ${p.line}`}
                        />
                      </td>
                      <td className="px-2 py-1.5">
                        <Input
                          className="h-8"
                          value={r.kategorie || r.hauptkategorie}
                          onChange={(e) => editRow(p.line, { kategorie: e.target.value })}
                          aria-label={`Kategorie, Zeile ${p.line}`}
                          disabled={!fields.has('kategorie')}
                        />
                        <span className="block text-[11px] text-muted-foreground truncate mt-0.5">{p.kategorieLabel}</span>
                      </td>
                      <td className="px-2 py-1.5">
                        <Input
                          className="h-8"
                          inputMode="decimal"
                          value={r.einzelgewicht}
                          onChange={(e) => editRow(p.line, { einzelgewicht: e.target.value })}
                          aria-label={`Gewicht, Zeile ${p.line}`}
                          disabled={!fields.has('einzelgewicht')}
                        />
                      </td>
                      <td className="px-2 py-1.5">
                        <Input
                          className="h-8"
                          inputMode="numeric"
                          value={r.standard_anzahl}
                          onChange={(e) => editRow(p.line, { standard_anzahl: e.target.value })}
                          aria-label={`Anzahl, Zeile ${p.line}`}
                          disabled={!fields.has('standard_anzahl')}
                        />
                      </td>
                      <td className="px-2 py-1.5 text-xs">
                        {p.messages.map((m) => (
                          <span key={m} className={cn('block', p.state === 'error' ? 'text-destructive-text' : 'text-muted-foreground')}>
                            {m}
                          </span>
                        ))}
                        {p.warnings.map((w) => (
                          <span key={w} className="flex items-start gap-1 text-accent-orange">
                            <AlertTriangle className="h-3 w-3 mt-0.5 shrink-0" aria-hidden />
                            {w}
                          </span>
                        ))}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          {preview.length > PREVIEW_LIMIT && (
            <p className="text-xs text-muted-foreground">
              Angezeigt werden {PREVIEW_LIMIT} von {preview.length} Zeilen – importiert werden alle.
            </p>
          )}

          <div className="flex flex-wrap gap-2 justify-between">
            <Button type="button" variant="ghost" onClick={() => (isTemplate ? reset() : setStep('mapping'))}>
              Zurück
            </Button>
            <Button type="button" onClick={() => void runImport()} disabled={busy || counts.new + counts.update === 0}>
              {counts.new + counts.update} {counts.new + counts.update === 1 ? 'Gegenstand' : 'Gegenstände'} importieren
            </Button>
          </div>
        </div>
      )}

      {step === 'done' && result && (
        <div className="space-y-4">
          <div className="flex items-start gap-3">
            <CheckCircle2 className="h-6 w-6 text-primary shrink-0" aria-hidden />
            <div className="space-y-1 text-sm">
              <p className="font-medium">
                {result.created} neu angelegt
                {result.updated > 0 ? `, ${result.updated} aktualisiert` : ''}.
              </p>
              {result.newKategorien + result.newHauptkategorien + result.newTransportmittel + result.newTags > 0 && (
                <p className="text-muted-foreground">
                  Neu in den Stammdaten:{' '}
                  {[
                    result.newHauptkategorien && `${result.newHauptkategorien} Hauptkategorien`,
                    result.newKategorien && `${result.newKategorien} Kategorien`,
                    result.newTransportmittel && `${result.newTransportmittel} Transportmittel`,
                    result.newTags && `${result.newTags} Tags`,
                  ]
                    .filter(Boolean)
                    .join(', ')}
                </p>
              )}
            </div>
          </div>
          <div className="flex flex-wrap gap-2 justify-between">
            <Button type="button" variant="outline" disabled={busy} onClick={() => void undo(result.importId)}>
              <Undo2 className="h-4 w-4 mr-2" aria-hidden />
              Import rückgängig machen
            </Button>
            <Button type="button" onClick={() => close(false)}>
              Fertig
            </Button>
          </div>
        </div>
      )}
    </ResponsiveModal>
  )
}
