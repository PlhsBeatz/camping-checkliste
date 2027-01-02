'use client'

import { apiFehlertext } from '@/lib/api-fehlertext'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { ConfigPageLayout } from '@/components/config-page-layout'
import { useAuth } from '@/components/auth-provider'
import { Download, Upload, ChevronDown, Info } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { cn } from '@/lib/utils'
import type { BackupPreset } from '@/lib/data-backup'
import type { Vacation } from '@/lib/db/types'
import type { ApiResponse } from '@/lib/api-types'
import { Checkbox } from '@/components/ui/checkbox'
import { Label } from '@/components/ui/label'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { isZipMagic, parseBackupZip } from '@/lib/data-backup/backup-zip'
import { buildBackupZipInBrowser, uploadR2FilesFromBackup } from '@/lib/data-backup/client-r2-transfer'

/** Presets in der UI (ohne Legacy referenceCore und ohne separates auth-Preset) */
type UiPresetKey = Exclude<BackupPreset, 'referenceCore' | 'auth'>

/** Reihenfolge der Bereiche; Texte unter `datensicherung.presets.<id>`. */
const PRESET_IDS: UiPresetKey[] = [
  'equipment',
  'referenceStammdaten',
  'vacations',
  'places',
  'toolsChecklists',
  'wartung',
]

/** Dezentes i-Symbol mit ausführlicherem Hinweis (Popover). */
function DetailHint({ children, label }: { children: ReactNode; label?: string }) {
  const t = useTranslations('datensicherung')
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="inline-flex shrink-0 rounded-full p-0.5 text-muted-foreground/60 hover:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          aria-label={label ?? t('moreInfo')}
        >
          <Info className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden />
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        side="bottom"
        className="w-[min(20rem,calc(100vw-2rem))] p-3 text-xs leading-relaxed text-muted-foreground"
      >
        {children}
      </PopoverContent>
    </Popover>
  )
}

function emptyUiPresetState(): Record<UiPresetKey, boolean> {
  return {
    equipment: false,
    referenceStammdaten: false,
    vacations: false,
    places: false,
    toolsChecklists: false,
    wartung: false,
  }
}

/** Fehlerantwort des Exports; Texte übersetzt der Aufrufer. */
type ExportFailure =
  | { kind: 'text'; text: string }
  | { kind: 'html'; status: number }
  | { kind: 'status'; status: number }

async function parseExportFailureResponse(res: Response): Promise<ExportFailure> {
  const text = await res.text()
  const trimmed = text.trimStart()
  if (trimmed.startsWith('{')) {
    try {
      const j = JSON.parse(text) as { error?: string }
      if (typeof j.error === 'string' && j.error.trim()) return { kind: 'text', text: j.error.trim() }
    } catch {
      /* weiter mit Klartext/HTML */
    }
  }
  if (/^<!DOCTYPE\b/i.test(trimmed) || /^<html\b/i.test(trimmed)) {
    return { kind: 'html', status: res.status }
  }
  const snippet = text.trim().slice(0, 400)
  return snippet.length > 0 ? { kind: 'text', text: snippet } : { kind: 'status', status: res.status }
}

export default function DatensicherungPage() {
  const t = useTranslations('datensicherung')
  const tc = useTranslations('common')
  const { canAccessSystemAdmin, loading } = useAuth()
  const router = useRouter()
  const [vacations, setVacations] = useState<Vacation[]>([])
  const [presetState, setPresetState] = useState<Record<UiPresetKey, boolean>>(emptyUiPresetState)
  const [fullExport, setFullExport] = useState(true)
  const [selectedVacationIds, setSelectedVacationIds] = useState<Set<string>>(new Set())
  const [vacationPickerOpen, setVacationPickerOpen] = useState(false)
  const [autoClosure, setAutoClosure] = useState(true)
  const [includeR2Photos, setIncludeR2Photos] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [importReport, setImportReport] = useState<string | null>(null)

  useEffect(() => {
    if (!loading && !canAccessSystemAdmin) {
      router.replace('/einstellungen')
    }
  }, [loading, canAccessSystemAdmin, router])

  useEffect(() => {
    void (async () => {
      try {
        const res = await fetch('/api/vacations')
        const json = (await res.json()) as ApiResponse<Vacation[]>
        if (json.success && json.data) setVacations(json.data)
      } catch {
        setVacations([])
      }
    })()
  }, [])

  const selectedPresets = useMemo((): BackupPreset[] | undefined => {
    if (fullExport) return undefined
    const keys = (Object.keys(presetState) as UiPresetKey[]).filter((k) => presetState[k])
    return keys.length ? keys : undefined
  }, [fullExport, presetState])

  const toggleVac = (id: string) => {
    setSelectedVacationIds((prev) => {
      const n = new Set(prev)
      if (n.has(id)) n.delete(id)
      else n.add(id)
      return n
    })
  }

  const runExport = useCallback(async () => {
    setMessage(null)
    setBusy(true)
    try {
      /* Daten immer als JSON holen; Bilder lädt und packt danach der Browser (#287) */
      const res = await fetch('/api/admin/data-export', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          presets: selectedPresets,
          vacationIds: selectedVacationIds.size > 0 ? [...selectedVacationIds] : undefined,
          autoClosure,
        }),
      })
      if (!res.ok) {
        const failure = await parseExportFailureResponse(res)
        setMessage(
          failure.kind === 'text'
            ? failure.text
            : failure.kind === 'html'
              ? t('exportHtml', { status: failure.status })
              : t('exportFailedStatus', { status: failure.status })
        )
        return
      }
      const json = (await res.json()) as {
        success?: boolean
        data?: { meta?: { options?: Record<string, unknown> }; data?: Record<string, unknown> }
        warnings?: string[]
        error?: string
      }
      if (!json.success || !json.data) {
        setMessage(apiFehlertext(json) ?? t('exportFailed'))
        return
      }

      const runTs = new Date().toISOString().slice(0, 19).replace(/:/g, '-')
      const download = (blob: Blob, filename: string) => {
        const a = document.createElement('a')
        a.href = URL.createObjectURL(blob)
        a.download = filename
        a.click()
        URL.revokeObjectURL(a.href)
      }

      if (!includeR2Photos) {
        download(
          new Blob([JSON.stringify(json.data, null, 2)], { type: 'application/json;charset=utf-8' }),
          `camping-backup-${runTs}.json`
        )
        setMessage(
          t('exportOk') +
            (json.warnings?.length
              ? t('exportHints', { list: json.warnings.slice(0, 3).join(' — ') })
              : '')
        )
        return
      }

      const bundle = json.data
      if (bundle.meta) bundle.meta.options = { ...bundle.meta.options, includeR2Photos: true }
      const result = await buildBackupZipInBrowser(bundle, json.warnings ?? [], (done, total) =>
        setMessage(t('imagesLoading', { done, total }))
      )
      download(new Blob([new Uint8Array(result.zip)], { type: 'application/zip' }), `camping-backup-${runTs}.zip`)
      const fehlend = result.total - result.included
      setMessage(
        t('zipOk', { included: result.included, total: result.total }) +
          (fehlend > 0 ? t('zipMissing', { count: fehlend }) : '')
      )
    } catch (e) {
      setMessage(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }, [selectedPresets, selectedVacationIds, autoClosure, includeR2Photos, t])

  const runImport = async (dryRun: boolean, file: File | null) => {
    setImportReport(null)
    setMessage(null)
    if (!file) {
      setMessage(t('chooseFile'))
      return
    }
    setBusy(true)
    try {
      /*
       * ZIP mit Bildern im Browser entpacken (#287): Daten gehen als backup.json an den Import,
       * die Dateien danach einzeln an /api/admin/data-backup/r2 – nicht alles in einem Request.
       */
      let uploadFile: File = file
      let zipR2: { files: Map<string, Uint8Array>; contentTypes: Record<string, string> } | null = null
      const head = new Uint8Array(await file.slice(0, 4).arrayBuffer())
      if (isZipMagic(head)) {
        let parsed: ReturnType<typeof parseBackupZip>
        try {
          parsed = parseBackupZip(new Uint8Array(await file.arrayBuffer()))
        } catch (e) {
          setMessage(e instanceof Error ? e.message : String(e))
          return
        }
        uploadFile = new File([JSON.stringify(parsed.rawBundle)], 'backup.json', {
          type: 'application/json',
        })
        zipR2 = { files: parsed.r2Files, contentTypes: parsed.r2ContentTypes }
      }

      const fd = new FormData()
      fd.append('file', uploadFile)
      fd.append('dryRun', dryRun ? 'true' : 'false')
      const res = await fetch('/api/admin/data-import', {
        method: 'POST',
        body: fd,
      })
      const json = (await res.json()) as {
        success?: boolean
        data?: {
          warnings?: string[]
          errors?: string[]
          tablesWritten?: Record<string, number>
          dryRun?: boolean
          r2ObjectsWritten?: number
        }
        error?: string
      }
      if (!res.ok) {
        setMessage(apiFehlertext(json) ?? tc('importFailed'))
        return
      }
      const d = json.data
      let r2Line = ''
      if (zipR2 && zipR2.files.size > 0) {
        if (dryRun) {
          r2Line = t('zipDryRun', { count: zipR2.files.size })
        } else {
          const up = await uploadR2FilesFromBackup(zipR2.files, zipR2.contentTypes, (done, total) =>
            setMessage(t('imagesUploading', { done, total }))
          )
          setMessage(null)
          r2Line =
            t('imagesApplied', { written: up.written, total: zipR2.files.size }) +
            (up.errors.length
              ? t('imagesErrors', {
                  count: up.errors.length,
                  list: up.errors.slice(0, 5).join('; '),
                })
              : '')
        }
      } else if (!dryRun && d?.r2ObjectsWritten !== undefined) {
        r2Line =
          d.r2ObjectsWritten > 0
            ? t('imagesWritten', { count: d.r2ObjectsWritten })
            : t('noImagesWritten')
      }
      const lines = [
        dryRun ? t('dryRunHeader') : t('importDone'),
        d?.errors?.length
          ? t('dbErrors', { count: d.errors.length, list: d.errors.slice(0, 8).join('; ') })
          : t('noDbErrors'),
        d?.warnings?.length
          ? t('warnings', { count: d.warnings.length, list: d.warnings.slice(0, 12).join(' | ') })
          : '',
        d?.tablesWritten
          ? t('rowsPerTable', {
              list: Object.entries(d.tablesWritten)
                .filter(([, n]) => n > 0)
                .map(([table, n]) => `${table}:${n}`)
                .join(', '),
            })
          : '',
        r2Line,
      ]
      setImportReport(lines.filter(Boolean).join('\n\n'))
      if (!dryRun && json.success) setMessage(t('importComplete'))
    } catch (e) {
      setMessage(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  if (loading || !canAccessSystemAdmin) {
    return (
      <ConfigPageLayout>
        <p className="text-sm text-muted-foreground">{tc('pageLoading')}</p>
      </ConfigPageLayout>
    )
  }

  return (
    <ConfigPageLayout>
      <div className="space-y-6">
      <Card>
            <CardHeader>
              <CardTitle>{t('export')}</CardTitle>
              <CardDescription>{t('teamScope')}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-6">
              <div className="flex items-start gap-2">
                <Checkbox
                  id="full"
                  checked={fullExport}
                  onCheckedChange={(c) => {
                    const on = c === true
                    setFullExport(on)
                    if (on) {
                      setPresetState(emptyUiPresetState())
                      setSelectedVacationIds(new Set())
                      setVacationPickerOpen(false)
                    }
                  }}
                />
                <div>
                  <div className="flex items-center gap-1.5">
                    <Label htmlFor="full" className="font-medium">
                      {t('fullExport')}
                    </Label>
                    <DetailHint>{t('fullExportDetail')}</DetailHint>
                  </div>
                  <p className="text-sm text-muted-foreground">{t('fullExportHint')}</p>
                </div>
              </div>

              {!fullExport && (
                <div className="space-y-3 pl-1">
                  <p className="text-sm font-medium">{t('chooseAreas')}</p>
                  {PRESET_IDS.map((id) => (
                    <div key={id} className="flex items-start gap-2">
                      <Checkbox
                        id={id}
                        checked={presetState[id]}
                        onCheckedChange={(c) =>
                          setPresetState((s) => ({ ...s, [id]: c === true }))
                        }
                      />
                      <div>
                        <div className="flex items-center gap-1.5">
                          <Label htmlFor={id} className="font-medium">
                            {t(`presets.${id}.label`)}
                          </Label>
                          <DetailHint>{t(`presets.${id}.detail`)}</DetailHint>
                        </div>
                        <p className="text-xs text-muted-foreground">{t(`presets.${id}.hint`)}</p>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <div className="flex items-start gap-2">
                <Checkbox
                  id="inclR2"
                  checked={includeR2Photos}
                  onCheckedChange={(c) => setIncludeR2Photos(c === true)}
                />
                <div>
                  <div className="flex items-center gap-1.5">
                    <Label htmlFor="inclR2" className="font-medium">
                      {t('images')}
                    </Label>
                    <DetailHint>{t('imagesDetail')}</DetailHint>
                  </div>
                  <p className="text-sm text-muted-foreground">{t('imagesHint')}</p>
                </div>
              </div>

              <div className="space-y-2">
                <Collapsible open={vacationPickerOpen} onOpenChange={setVacationPickerOpen}>
                  <CollapsibleTrigger
                    className={cn(
                      'flex w-full items-center justify-between gap-2 rounded-md border border-input bg-background px-3 py-2.5 text-left text-sm font-medium',
                      'hover:bg-secondary hover:text-secondary-foreground',
                      'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2'
                    )}
                  >
                    <span>
                      {t('someVacations')}
                      {selectedVacationIds.size > 0
                        ? t('selectedCount', { count: selectedVacationIds.size })
                        : ''}
                    </span>
                    <ChevronDown
                      className={cn(
                        'h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-200',
                        vacationPickerOpen && 'rotate-180'
                      )}
                    />
                  </CollapsibleTrigger>
                  <CollapsibleContent>
                    <div className="space-y-2 pt-3">
                      <div className="flex items-start gap-1.5">
                        <p className="text-xs text-muted-foreground">{t('vacationsHint')}</p>
                        <DetailHint>{t('vacationsDetail')}</DetailHint>
                      </div>
                      <div className="max-h-40 overflow-y-auto border rounded-md p-2 space-y-2 text-sm">
                        {vacations.length === 0 ? (
                          <span className="text-muted-foreground">{t('noVacations')}</span>
                        ) : (
                          vacations.map((v) => (
                            <div key={v.id} className="flex items-center gap-2">
                              <Checkbox
                                id={`v-${v.id}`}
                                checked={selectedVacationIds.has(v.id)}
                                onCheckedChange={() => toggleVac(v.id)}
                              />
                              <Label htmlFor={`v-${v.id}`} className="cursor-pointer font-normal">
                                {v.titel}
                              </Label>
                            </div>
                          ))
                        )}
                      </div>
                    </div>
                  </CollapsibleContent>
                </Collapsible>
              </div>

              <div className="flex items-start gap-2">
                <Checkbox
                  id="closure"
                  checked={autoClosure}
                  onCheckedChange={(c) => setAutoClosure(c === true)}
                  disabled={fullExport}
                />
                <div>
                  <div className="flex items-center gap-1.5">
                    <Label htmlFor="closure" className="font-medium">
                      {t('closure')}
                    </Label>
                    <DetailHint>{t('closureDetail')}</DetailHint>
                  </div>
                  <p className="text-xs text-muted-foreground">{t('closureHint')}</p>
                </div>
              </div>

              <Button onClick={runExport} disabled={busy} className="gap-2">
                <Download className="h-4 w-4" />
                {busy
                  ? t('exporting')
                  : includeR2Photos
                    ? t('downloadWithImages')
                    : t('download')}
              </Button>
            </CardContent>
          </Card>

          <R2UmzugCard disabled={busy} />

          <Card>
            <CardHeader>
              <div className="flex items-center gap-1.5">
                <CardTitle>{t('reoptimizeTitle')}</CardTitle>
                <DetailHint>{t('reoptimizeDetail')}</DetailHint>
              </div>
              <CardDescription>{t('reoptimizeDescription')}</CardDescription>
            </CardHeader>
            <CardContent>
              <ReoptimizeFotosButton disabled={busy} />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <div className="flex items-center gap-1.5">
                <CardTitle>{t('import')}</CardTitle>
                <DetailHint>{t('importDetail')}</DetailHint>
              </div>
              <CardDescription>{t('importDescription')}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <ImportFileControls
                busy={busy}
                onDryRun={(file) => runImport(true, file)}
                onImport={(file) => runImport(false, file)}
              />
              {importReport && (
                <pre className="text-xs whitespace-pre-wrap bg-muted/50 rounded-md p-3 border">
                  {importReport}
                </pre>
              )}
            </CardContent>
          </Card>

      {message && (
        <p className="text-sm text-muted-foreground border rounded-md p-3 bg-muted/30">{message}</p>
      )}
      </div>
    </ConfigPageLayout>
  )
}

/** Fehler beim JSON-Lesen; Texte übersetzt der Aufrufer. */
type FetchJsonFailure =
  | { ok: false; kind: 'html'; status: number }
  | { ok: false; kind: 'notJson'; status: number; snippet: string }
  | { ok: false; kind: 'invalidJson'; error: string }

async function parseFetchJson(
  res: Response
): Promise<{ ok: true; json: Record<string, unknown> } | FetchJsonFailure> {
  const ct = res.headers.get('content-type') || ''
  const text = await res.text()
  if (!ct.includes('application/json')) {
    const htmlish = /<!\s*DOCTYPE/i.test(text)
    return htmlish
      ? { ok: false, kind: 'html', status: res.status }
      : { ok: false, kind: 'notJson', status: res.status, snippet: text.slice(0, 200) }
  }
  try {
    return { ok: true, json: JSON.parse(text) as Record<string, unknown> }
  } catch (e) {
    return { ok: false, kind: 'invalidJson', error: e instanceof Error ? e.message : String(e) }
  }
}

interface R2UmzugDaten {
  offen: number
  umgezogen?: number
  ohneDatei?: number
  uebersprungen?: string[]
  fehler?: string[]
}

/** Bestandsdateien in den Team-Bereich verschieben (#407) – nur sichtbar, solange etwas offen ist */
function R2UmzugCard({ disabled }: { disabled: boolean }) {
  const t = useTranslations('datensicherung')
  const [offen, setOffen] = useState<number | null>(null)
  const [laeuft, setLaeuft] = useState(false)
  const [bericht, setBericht] = useState<string | null>(null)

  useEffect(() => {
    let abgebrochen = false
    void (async () => {
      try {
        const res = await fetch('/api/admin/r2-umzug', { cache: 'no-store' })
        const json = (await res.json()) as ApiResponse<R2UmzugDaten>
        if (!abgebrochen && json.success && json.data) setOffen(json.data.offen)
      } catch {
        /* Karte bleibt verborgen */
      }
    })()
    return () => {
      abgebrochen = true
    }
  }, [])

  const starten = async () => {
    setLaeuft(true)
    setBericht(null)
    let umgezogen = 0
    let ohneDatei = 0
    const uebersprungen = new Set<string>()
    const fehler: string[] = []
    try {
      // Stapelweise bis nichts mehr offen ist oder ein Lauf nichts mehr schafft
      for (let runde = 0; runde < 200; runde++) {
        const res = await fetch('/api/admin/r2-umzug', { method: 'POST', cache: 'no-store' })
        const json = (await res.json()) as ApiResponse<R2UmzugDaten>
        if (!json.success || !json.data) {
          fehler.push(apiFehlertext(json) ?? t('errorStatus', { status: res.status }))
          break
        }
        const d = json.data
        umgezogen += d.umgezogen ?? 0
        ohneDatei += d.ohneDatei ?? 0
        d.uebersprungen?.forEach((k) => uebersprungen.add(k))
        fehler.push(...(d.fehler ?? []))
        setOffen(d.offen)
        if (d.offen === 0 || (d.umgezogen ?? 0) === 0) break
      }
    } catch (e) {
      fehler.push(e instanceof Error ? e.message : String(e))
    } finally {
      const teile = [t('r2UmzugErgebnis', { umgezogen })]
      if (ohneDatei > 0) teile.push(t('r2UmzugOhneDatei', { anzahl: ohneDatei }))
      if (uebersprungen.size > 0) teile.push(t('r2UmzugUebersprungen', { anzahl: uebersprungen.size }))
      if (fehler.length > 0) teile.push(t('r2UmzugFehler', { anzahl: fehler.length, erster: fehler[0] ?? '' }))
      setBericht(teile.join(' '))
      setLaeuft(false)
    }
  }

  if (offen === null || (offen === 0 && bericht === null)) return null

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('r2UmzugTitle')}</CardTitle>
        <CardDescription>{t('r2UmzugDescription')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="text-sm">{offen === 0 ? t('r2UmzugFertig') : t('r2UmzugOffen', { anzahl: offen })}</p>
        {offen > 0 && (
          <Button onClick={() => void starten()} disabled={disabled || laeuft}>
            {laeuft ? t('r2UmzugLaeuft') : t('r2UmzugStarten')}
          </Button>
        )}
        {bericht && <p className="text-sm text-muted-foreground">{bericht}</p>}
      </CardContent>
    </Card>
  )
}

function ReoptimizeFotosButton({ disabled }: { disabled: boolean }) {
  const t = useTranslations('datensicherung')
  const [loading, setLoading] = useState(false)
  const failureMessage = (f: FetchJsonFailure) =>
    f.kind === 'html'
      ? t('responseHtml', { status: f.status })
      : f.kind === 'notJson'
        ? t('responseNotJson', { status: f.status, snippet: f.snippet })
        : t('responseInvalidJson', { error: f.error })
  const [report, setReport] = useState<string | null>(null)

  const runDry = async () => {
    setLoading(true)
    setReport(null)
    try {
      const res = await fetch('/api/admin/camping-fotos/reoptimize', {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dryRun: true }),
      })
      const parsed = await parseFetchJson(res)
      if (!parsed.ok) {
        setReport(failureMessage(parsed))
        return
      }
      const root = parsed.json
      const err = typeof root.error === 'string' ? root.error : null
      if (!res.ok) {
        setReport(err ?? t('errorStatus', { status: res.status }))
        return
      }
      const data = root.data as Record<string, unknown> | undefined
      const total = typeof data?.total === 'number' ? data.total : 0
      const batchesNeeded = typeof data?.batchesNeeded === 'number' ? data.batchesNeeded : 0
      const batchSize = typeof data?.batchSize === 'number' ? data.batchSize : 0
      const enc = data?.reoptimizeEncode as { maxEdge?: number; webpQuality?: number } | undefined
      const encTxt =
        enc && typeof enc.maxEdge === 'number' && typeof enc.webpQuality === 'number'
          ? t('encInfo', { maxEdge: enc.maxEdge, quality: enc.webpQuality })
          : ''
      const mpLim = typeof data?.maxDecodeMegapixels === 'number' ? data.maxDecodeMegapixels : undefined
      const mpTxt =
        typeof mpLim === 'number'
          ? t('mpInfo', { mp: mpLim })
          : ''
      const note = typeof data?.note === 'string' ? data.note : ''
      setReport(
        `${t('dryReport', { total, batches: batchesNeeded, batchSize })}${encTxt}${mpTxt} ${note}`
      )
    } catch (e) {
      setReport(e instanceof Error ? e.message : String(e))
    } finally {
      setLoading(false)
    }
  }

  const [frage, setFrage] = useState(false)

  const runFull = async () => {
    setLoading(true)
    setReport(null)
    try {
      let offset = 0
      let rounds = 0
      let processedSum = 0
      let bytesBeforeSum = 0
      let bytesAfterSum = 0
      const errAcc: string[] = []

      while (rounds < 250) {
        const res = await fetch('/api/admin/camping-fotos/reoptimize', {
          method: 'POST',
          credentials: 'same-origin',
          cache: 'no-store',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ dryRun: false, batchOffset: offset }),
        })
        const parsed = await parseFetchJson(res)
        if (!parsed.ok) {
          setReport(failureMessage(parsed))
          return
        }
        const root = parsed.json
        if (!res.ok) {
          setReport(
            typeof root.error === 'string' ? root.error : t('errorStatus', { status: res.status })
          )
          return
        }
        const data = root.data as Record<string, unknown> | undefined
        if (!data) {
          setReport(t('noDataField'))
          return
        }
        processedSum += typeof data.processedInBatch === 'number' ? data.processedInBatch : 0
        bytesBeforeSum += typeof data.batchBytesBefore === 'number' ? data.batchBytesBefore : 0
        bytesAfterSum += typeof data.batchBytesAfter === 'number' ? data.batchBytesAfter : 0
        if (Array.isArray(data.errors)) {
          for (const x of data.errors) {
            if (typeof x === 'string') errAcc.push(x)
          }
        }
        const totalRows = typeof data.total === 'number' ? data.total : 0
        rounds++
        setReport(
          t('progress', {
            round: rounds,
            processed: processedSum,
            max: totalRows ? t('progressMax', { total: totalRows }) : '',
          })
        )
        const complete = data.complete === true
        const nextRaw = data.nextBatchOffset
        const next =
          typeof nextRaw === 'number' ? nextRaw : nextRaw === null ? null : undefined
        if (complete || next == null) break
        offset = next
        await new Promise<void>((resolve) => {
          window.setTimeout(resolve, 150)
        })
      }

      const errPreview = 25
      const errTail =
        errAcc.length > 0
          ? t('errTail', {
              count: errAcc.length,
              list: errAcc.slice(0, errPreview).join('; '),
              more:
                errAcc.length > errPreview
                  ? t('errMore', { count: errAcc.length - errPreview })
                  : '',
            })
          : ''
      const noneWritten =
        processedSum === 0 && rounds > 0
          ? t('noneWritten')
          : ''

      setReport(
        t('finished', {
          rounds,
          processed: processedSum,
          none: noneWritten,
          before: bytesBeforeSum,
          after: bytesAfterSum,
          errors: errTail,
        })
      )
    } catch (e) {
      setReport(e instanceof Error ? e.message : String(e))
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" disabled={disabled || loading} onClick={() => void runDry()}>
          {t('dryRun')}
        </Button>
        <Button type="button" disabled={disabled || loading} onClick={() => setFrage(true)}>
          {t('recompress')}
        </Button>
      </div>
      {report && <p className="text-xs text-muted-foreground whitespace-pre-wrap">{report}</p>}
      <ConfirmDialog
        open={frage}
        onOpenChange={setFrage}
        title={t('reoptimizeTitle')}
        description={t('reoptimizeConfirm')}
        confirmLabel={t('recompress')}
        onConfirm={() => void runFull()}
      />
    </div>
  )
}

function ImportFileControls({
  busy,
  onDryRun,
  onImport,
}: {
  busy: boolean
  onDryRun: (file: File | null) => void
  onImport: (file: File | null) => void
}) {
  const t = useTranslations('datensicherung')
  const [file, setFile] = useState<File | null>(null)
  const [frage, setFrage] = useState(false)
  return (
    <div className="flex flex-wrap gap-3 items-center">
      <label className="flex items-center gap-2 cursor-pointer">
        <span className="text-sm sr-only">{t('backupFile')}</span>
        <input
          type="file"
          accept="application/json,.json,application/zip,.zip"
          className="text-sm max-w-[220px]"
          onChange={(e) => setFile(e.target.files?.[0] ?? null)}
        />
      </label>
      <Button
        variant="outline"
        disabled={busy}
        className="gap-2"
        onClick={() => onDryRun(file)}
      >
        <Upload className="h-4 w-4" />
        {t('dryRun')}
      </Button>
      <Button variant="default" disabled={busy} className="gap-2" onClick={() => (file ? setFrage(true) : onImport(null))}>
        {t('doImport')}
      </Button>
      <ConfirmDialog
        open={frage}
        onOpenChange={setFrage}
        title={t('importTitle')}
        description={t('importConfirm')}
        confirmLabel={t('doImport')}
        onConfirm={() => onImport(file)}
      />
    </div>
  )
}
