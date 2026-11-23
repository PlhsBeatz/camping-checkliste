'use client'

/**
 * CSV-Import der Ausrüstung (#257): Datei wählen → Spalten zuordnen → Vorschau → importieren.
 * Parsen und Prüfen laufen im Browser; der Server legt nur geprüfte Zeilen per Batch an.
 */
import { useMemo, useState } from 'react'
import { toast } from 'sonner'
import { ResponsiveModal } from '@/components/ui/responsive-modal'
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
import { fetchApiData } from '@/lib/api-query'
import {
  CSV_IMPORT_MAX_ROWS,
  EQUIPMENT_CSV_FIELDS,
  buildImportPreview,
  guessMapping,
  parseCsv,
  type EquipmentCsvField,
  type EquipmentCsvMapping,
  type ParsedCsv,
} from '@/lib/equipment-csv'
import type { Category, EquipmentItem } from '@/lib/db/types'
import { cn } from '@/lib/utils'

type Props = {
  open: boolean
  onOpenChange: (open: boolean) => void
  categories: Category[]
  equipmentItems: EquipmentItem[]
  onImported: () => void
}

const NONE = '__none__'
const PREVIEW_ROWS = 50

export function EquipmentCsvImportDialog({
  open,
  onOpenChange,
  categories,
  equipmentItems,
  onImported,
}: Props) {
  const [fileName, setFileName] = useState<string | null>(null)
  const [csv, setCsv] = useState<ParsedCsv | null>(null)
  const [mapping, setMapping] = useState<EquipmentCsvMapping | null>(null)
  const [fallbackKategorie, setFallbackKategorie] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const reset = () => {
    setFileName(null)
    setCsv(null)
    setMapping(null)
    setFallbackKategorie(null)
  }

  const sortedCategories = useMemo(
    () => [...categories].sort((a, b) => a.titel.localeCompare(b.titel, 'de')),
    [categories]
  )

  const preview = useMemo(() => {
    if (!csv || !mapping || mapping.was == null) return []
    return buildImportPreview(csv, mapping, categories, equipmentItems, fallbackKategorie)
  }, [csv, mapping, categories, equipmentItems, fallbackKategorie])

  const okRows = preview.filter((p) => p.state === 'ok')
  const errorCount = preview.filter((p) => p.state === 'error').length
  const dupCount = preview.filter((p) => p.state === 'duplicate').length
  const tooMany = okRows.length > CSV_IMPORT_MAX_ROWS

  const onFile = async (file: File | undefined) => {
    if (!file) return
    if (file.size > 2 * 1024 * 1024) {
      toast.error('Datei zu groß (max. 2 MB)')
      return
    }
    const parsed = parseCsv(await file.text())
    if (parsed.headers.length === 0) {
      toast.error('Keine Daten in der Datei gefunden')
      return
    }
    setFileName(file.name)
    setCsv(parsed)
    setMapping(guessMapping(parsed.headers))
  }

  const setField = (key: EquipmentCsvField, value: string) => {
    setMapping((m) => (m ? { ...m, [key]: value === NONE ? null : Number(value) } : m))
  }

  const runImport = async () => {
    setBusy(true)
    try {
      const result = await fetchApiData<{ created: number; skippedUnknownCategory: number }>(
        '/api/equipment-items/import',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ items: okRows.map((r) => r.row) }),
        }
      )
      toast.success(
        `${result.created} ${result.created === 1 ? 'Gegenstand' : 'Gegenstände'} importiert`
      )
      onImported()
      reset()
      onOpenChange(false)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Import fehlgeschlagen')
    } finally {
      setBusy(false)
    }
  }

  return (
    <ResponsiveModal
      open={open}
      onOpenChange={(o) => {
        if (!o) reset()
        onOpenChange(o)
      }}
      title="Ausrüstung aus CSV importieren"
      description="Erste Zeile = Spaltenüberschriften. Trennzeichen (Semikolon, Komma, Tab) wird erkannt."
      contentClassName="sm:max-w-3xl"
    >
      <div className="space-y-5">
        <div className="space-y-1.5">
          <Label htmlFor="csv-file">CSV-Datei</Label>
          <Input
            id="csv-file"
            type="file"
            accept=".csv,text/csv,text/plain"
            onChange={(e) => void onFile(e.target.files?.[0])}
          />
          {fileName && csv && (
            <p className="text-xs text-muted-foreground">
              {fileName}: {csv.rows.length} Zeilen, {csv.headers.length} Spalten
            </p>
          )}
        </div>

        {csv && mapping && (
          <fieldset className="space-y-3">
            <legend className="text-sm font-medium mb-2">Spalten zuordnen</legend>
            <div className="grid gap-3 sm:grid-cols-2">
              {EQUIPMENT_CSV_FIELDS.map((f) => (
                <div key={f.key} className="space-y-1">
                  <Label htmlFor={`csv-map-${f.key}`} className="text-xs">
                    {f.label}
                    {f.required && ' *'}
                  </Label>
                  <Select
                    value={mapping[f.key] == null ? NONE : String(mapping[f.key])}
                    onValueChange={(v) => setField(f.key, v)}
                  >
                    <SelectTrigger id={`csv-map-${f.key}`}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={NONE}>– nicht importieren –</SelectItem>
                      {csv.headers.map((h, i) => (
                        <SelectItem key={i} value={String(i)}>
                          {h || `Spalte ${i + 1}`}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              ))}
              <div className="space-y-1">
                <Label htmlFor="csv-fallback-kategorie" className="text-xs">
                  Kategorie, wenn keine angegeben
                </Label>
                <Select
                  value={fallbackKategorie ?? NONE}
                  onValueChange={(v) => setFallbackKategorie(v === NONE ? null : v)}
                >
                  <SelectTrigger id="csv-fallback-kategorie">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE}>– keine –</SelectItem>
                    {sortedCategories.map((c) => (
                      <SelectItem key={c.id} value={c.id}>
                        {c.titel}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
          </fieldset>
        )}

        {preview.length > 0 && (
          <div className="space-y-2">
            <p className="text-sm" aria-live="polite">
              <strong>{okRows.length}</strong> werden importiert
              {dupCount > 0 && <> · {dupCount} schon vorhanden</>}
              {errorCount > 0 && (
                <>
                  {' '}
                  · <span className="text-destructive">{errorCount} fehlerhaft</span>
                </>
              )}
            </p>
            <div className="overflow-x-auto rounded-lg border border-subtle">
              <table className="w-full text-xs">
                <thead className="bg-muted/50 text-left">
                  <tr>
                    <th scope="col" className="px-2 py-1.5 font-medium">
                      Zeile
                    </th>
                    <th scope="col" className="px-2 py-1.5 font-medium">
                      Gegenstand
                    </th>
                    <th scope="col" className="px-2 py-1.5 font-medium">
                      Kategorie
                    </th>
                    <th scope="col" className="px-2 py-1.5 font-medium">
                      Hinweis
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {preview.slice(0, PREVIEW_ROWS).map((p) => (
                    <tr
                      key={p.line}
                      className={cn(
                        'border-t border-subtle',
                        p.state === 'error' && 'bg-destructive/5',
                        p.state === 'duplicate' && 'text-muted-foreground'
                      )}
                    >
                      <td className="px-2 py-1 tabular-nums">{p.line}</td>
                      <td className="px-2 py-1">{p.row?.was ?? '–'}</td>
                      <td className="px-2 py-1">{p.kategorieTitel ?? '–'}</td>
                      <td className={cn('px-2 py-1', p.state === 'error' && 'text-destructive')}>
                        {p.messages.join(' · ') || 'OK'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {preview.length > PREVIEW_ROWS && (
              <p className="text-xs text-muted-foreground">
                Vorschau zeigt die ersten {PREVIEW_ROWS} von {preview.length} Zeilen.
              </p>
            )}
            {tooMany && (
              <p className="text-xs text-destructive">
                Höchstens {CSV_IMPORT_MAX_ROWS} Zeilen pro Import – bitte Datei aufteilen.
              </p>
            )}
          </div>
        )}

        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Abbrechen
          </Button>
          <Button
            type="button"
            disabled={busy || okRows.length === 0 || tooMany}
            onClick={() => void runImport()}
          >
            {okRows.length > 0 ? `${okRows.length} importieren` : 'Importieren'}
          </Button>
        </div>
      </div>
    </ResponsiveModal>
  )
}
