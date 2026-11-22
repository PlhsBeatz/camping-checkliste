'use client'

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { ConfigPageLayout } from '@/components/config-page-layout'
import { useAuth } from '@/components/auth-provider'
import { Download, Upload, AlertTriangle, ChevronDown, Info } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { useRouter } from 'next/navigation'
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

const PRESET_META: { id: UiPresetKey; label: string; hint: string; detail?: string }[] = [
  {
    id: 'equipment',
    label: 'Ausrüstung',
    hint: 'Gegenstände, Links, Tags und Zuordnungen zu Mitreisenden.',
    detail:
      'Enthält Ausrüstungsgegenstände mit externen Links, Tag-Zuordnungen, fest zugeordnete Mitreisende je Gegenstand sowie Entweder-oder-Gruppen.',
  },
  {
    id: 'referenceStammdaten',
    label: 'Packlisten-Grundlagen',
    hint: 'Kategorien, Transportmittel, Tags, Mitreisende und Vorlagen.',
    detail:
      'Haupt- und Unterkategorien der Packliste, Transportmittel inkl. Festgewichte „Fest eingebaut“, Tag-Kategorien und Tags, Mitreisende-Stammdaten sowie Packlisten-Vorlagen mit Einträgen.',
  },
  {
    id: 'vacations',
    label: 'Urlaube & Packlisten',
    hint: 'Urlaube inkl. Mitreisenden, Campingplätzen und Packlisten-Einträgen.',
    detail:
      'Urlaubsdaten; Zuordnung von Mitreisenden und Campingplätzen; eine Packliste pro Urlaub (Ausrüstung oder temporäre Einträge); Zuordnung Mitreisende je Eintrag (wer / wie viele / welches Transportmittel).',
  },
  {
    id: 'places',
    label: 'Campingplätze',
    hint: 'Campingplätze und Foto-Angaben. Die Bilddateien selbst nur mit „Bilder“.',
    detail:
      'Campingplatz-Stammdaten, Zuordnung Urlaub↔Campingplatz und Foto-Metadaten. Die eigentlichen Bilddateien nur, wenn zusätzlich „Bilder“ aktiviert ist.',
  },
  {
    id: 'toolsChecklists',
    label: 'Checklisten & Optimierungen',
    hint: 'Checklisten unter Tools sowie Optimierungen inkl. Fotos.',
    detail:
      'Checklisten unter „Tools“ (Kategorien und Einträge) sowie das Optimierungen-Backlog inkl. Links und Foto-Metadaten.',
  },
  {
    id: 'wartung',
    label: 'Wartung & Verbrauch',
    hint: 'Fälligkeiten, Vorlagen und Verbrauchsmessungen.',
    detail:
      'Fälligkeiten inkl. Historie, Wartungs-Vorlagen, Verbrauch-Medien und Verbrauchsmessungen. Ohne „Ausrüstung“ ergänzt „Verknüpfungen ergänzen“ die zugeordneten Gegenstände und Transportmittel.',
  },
]

/** Dezentes i-Symbol mit ausführlicherem Hinweis (Popover). */
function DetailHint({ children, label = 'Mehr Infos' }: { children: ReactNode; label?: string }) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="inline-flex shrink-0 rounded-full p-0.5 text-muted-foreground/60 hover:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          aria-label={label}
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

async function parseExportFailureResponse(res: Response): Promise<string> {
  const text = await res.text()
  const trimmed = text.trimStart()
  if (trimmed.startsWith('{')) {
    try {
      const j = JSON.parse(text) as { error?: string }
      if (typeof j.error === 'string' && j.error.trim()) return j.error.trim()
    } catch {
      /* weiter mit Klartext/HTML */
    }
  }
  if (/^<!DOCTYPE\b/i.test(trimmed) || /^<html\b/i.test(trimmed)) {
    return `Der Server hat unerwartet geantwortet (HTTP ${res.status}). Bei vielen Bildern die Sicherung erneut versuchen; ggf. ohne Bilder exportieren oder in kleineren Schritten.`
  }
  const snippet = text.trim().slice(0, 400)
  return snippet.length > 0 ? snippet : `Export fehlgeschlagen (${res.status})`
}

export default function DatensicherungPage() {
  const { canAccessSystemAdmin, loading } = useAuth()
  const router = useRouter()
  const [vacations, setVacations] = useState<Vacation[]>([])
  const [presetState, setPresetState] = useState<Record<UiPresetKey, boolean>>(emptyUiPresetState)
  /* auth-Preset nur per API; UI nutzt includeAuth */
  const [fullExport, setFullExport] = useState(true)
  const [selectedVacationIds, setSelectedVacationIds] = useState<Set<string>>(new Set())
  const [vacationPickerOpen, setVacationPickerOpen] = useState(false)
  const [autoClosure, setAutoClosure] = useState(true)
  const [includeAuth, setIncludeAuth] = useState(false)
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
          includeAuth,
        }),
      })
      if (!res.ok) {
        setMessage(await parseExportFailureResponse(res))
        return
      }
      const json = (await res.json()) as {
        success?: boolean
        data?: { meta?: { options?: Record<string, unknown> }; data?: Record<string, unknown> }
        warnings?: string[]
        error?: string
      }
      if (!json.success || !json.data) {
        setMessage(json.error ?? 'Export fehlgeschlagen')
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
          `Export OK.${json.warnings?.length ? ` Hinweise: ${json.warnings.slice(0, 3).join(' — ')}` : ''}`
        )
        return
      }

      const bundle = json.data
      if (bundle.meta) bundle.meta.options = { ...bundle.meta.options, includeR2Photos: true }
      const result = await buildBackupZipInBrowser(bundle, json.warnings ?? [], (done, total) =>
        setMessage(`Bilder werden geladen … ${done}/${total}`)
      )
      download(new Blob([new Uint8Array(result.zip)], { type: 'application/zip' }), `camping-backup-${runTs}.zip`)
      const fehlend = result.total - result.included
      setMessage(
        `Export OK: ${result.included}/${result.total} Datei(en) in der ZIP.` +
          (fehlend > 0
            ? ` ${fehlend} Datei(en) fehlen – Hinweise in export-meta.json der ZIP.`
            : '')
      )
    } catch (e) {
      setMessage(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }, [selectedPresets, selectedVacationIds, autoClosure, includeAuth, includeR2Photos])

  const runImport = async (dryRun: boolean, file: File | null) => {
    setImportReport(null)
    setMessage(null)
    if (!file) {
      setMessage('Bitte zuerst eine Datei wählen (.json oder .zip).')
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
        setMessage(json.error ?? 'Import fehlgeschlagen')
        return
      }
      const d = json.data
      let r2Line = ''
      if (zipR2 && zipR2.files.size > 0) {
        if (dryRun) {
          r2Line = `ZIP enthält ${zipR2.files.size} Datei(en) – würden nach dem Daten-Import hochgeladen.`
        } else {
          const up = await uploadR2FilesFromBackup(zipR2.files, zipR2.contentTypes, (done, total) =>
            setMessage(`Bilder werden hochgeladen … ${done}/${total}`)
          )
          setMessage(null)
          r2Line =
            `${up.written}/${zipR2.files.size} Bilddatei(en) übernommen.` +
            (up.errors.length
              ? ` Fehler (${up.errors.length}): ${up.errors.slice(0, 5).join('; ')}`
              : '')
        }
      } else if (!dryRun && d?.r2ObjectsWritten !== undefined) {
        r2Line =
          d.r2ObjectsWritten > 0
            ? `${d.r2ObjectsWritten} Bilddatei(en) übernommen.`
            : 'Keine Bilddateien übernommen (Sicherung ohne Bilder oder Fehler — siehe Warnungen).'
      }
      const lines = [
        dryRun ? '(Probelauf — keine Schreibvorgänge)' : 'Import ausgeführt.',
        d?.errors?.length ? `Fehler (${d.errors.length}): ${d.errors.slice(0, 8).join('; ')}` : 'Keine DB-Fehler.',
        d?.warnings?.length ? `Warnungen (${d.warnings.length}): ${d.warnings.slice(0, 12).join(' | ')}` : '',
        d?.tablesWritten
          ? `Zeilen je Tabelle: ${Object.entries(d.tablesWritten)
              .filter(([, n]) => n > 0)
              .map(([t, n]) => `${t}:${n}`)
              .join(', ')}`
          : '',
        r2Line,
      ]
      setImportReport(lines.filter(Boolean).join('\n\n'))
      if (!dryRun && json.success) setMessage('Import abgeschlossen.')
    } catch (e) {
      setMessage(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  if (loading || !canAccessSystemAdmin) {
    return (
      <ConfigPageLayout>
        <p className="text-sm text-muted-foreground">Wird geladen…</p>
      </ConfigPageLayout>
    )
  }

  return (
    <ConfigPageLayout>
      <div className="space-y-6">
      <Card>
            <CardHeader>
              <CardTitle>Export</CardTitle>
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
                      Alles sichern
                    </Label>
                    <DetailHint>
                      Entspricht allen Datenbereichen. Anmeldedaten nur, wenn unten „Anmeldedaten“ aktiviert
                      ist.
                    </DetailHint>
                  </div>
                  <p className="text-sm text-muted-foreground">
                    Alle Bereiche der App. Anmeldedaten optional (siehe unten).
                  </p>
                </div>
              </div>

              {!fullExport && (
                <div className="space-y-3 pl-1">
                  <p className="text-sm font-medium">Bereiche wählen</p>
                  {PRESET_META.map((p) => (
                    <div key={p.id} className="flex items-start gap-2">
                      <Checkbox
                        id={p.id}
                        checked={presetState[p.id]}
                        onCheckedChange={(c) =>
                          setPresetState((s) => ({ ...s, [p.id]: c === true }))
                        }
                      />
                      <div>
                        <div className="flex items-center gap-1.5">
                          <Label htmlFor={p.id} className="font-medium">
                            {p.label}
                          </Label>
                          {p.detail ? <DetailHint>{p.detail}</DetailHint> : null}
                        </div>
                        <p className="text-xs text-muted-foreground">{p.hint}</p>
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
                      Bilder
                    </Label>
                    <DetailHint>
                      Packt die Dateien (Campingplatz- und Optimierungsfotos, Wohnwagen-Bilder,
                      Buchungs-Mails) zusammen mit den Textdaten in eine ZIP-Datei. Der Browser lädt die
                      Bilder einzeln und packt sie selbst – das kann bei vielen Fotos etwas dauern; Seite
                      bis zum Download geöffnet lassen. Ohne Häkchen erhalten Sie nur die Textdatei. Beim
                      Einspielen werden ZIP und Textdatei erkannt.
                    </DetailHint>
                  </div>
                  <p className="text-sm text-muted-foreground">
                    Campingplatz- und Optimierungsfotos in der Sicherung. Ohne Häkchen nur die Textdaten.
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-2">
                <Checkbox
                  id="inclAuth"
                  checked={includeAuth}
                  onCheckedChange={(c) => setIncludeAuth(c === true)}
                />
                <div>
                  <div className="flex items-center gap-1.5">
                    <Label htmlFor="inclAuth" className="font-medium flex items-center gap-1">
                      <AlertTriangle className="h-4 w-4 text-amber-600" />
                      Anmeldedaten
                    </Label>
                    <DetailHint>
                      Enthält Passwort-Hashes und Einladungs-Tokens – Datei wie ein Geheimnis behandeln. Ohne
                      Häkchen bleiben Login-Konten im Export absichtlich leer; Mitreisende ohne eigenes
                      Login sind davon nicht betroffen. Es werden nur Konten der aktuell genutzten App-Umgebung
                      exportiert.
                    </DetailHint>
                  </div>
                  <p className="text-sm text-muted-foreground">
                    Passwörter und Einladungen – Datei wie ein Geheimnis behandeln.
                  </p>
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
                      Bestimmte Urlaube
                      {selectedVacationIds.size > 0 ? ` (${selectedVacationIds.size} gewählt)` : ''}
                    </span>
                    <ChevronDown
                      className={cn(
                        'h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-200',
                        vacationPickerOpen && 'rotate-180'
                      )}
                    />
                  </CollapsibleTrigger>
                  <CollapsibleContent className="space-y-2 pt-3">
                    <div className="flex items-start gap-1.5">
                      <p className="text-xs text-muted-foreground">
                        Begrenzt die Sicherung auf die gewählten Urlaube und deren Packlisten.
                      </p>
                      <DetailHint>
                        Ohne „Packlisten-Grundlagen“ oder „Ausrüstung“ ergänzt „Verknüpfungen ergänzen“ die
                        nötigen Stammdaten automatisch, damit der Import vollständig bleibt.
                      </DetailHint>
                    </div>
                    <div className="max-h-40 overflow-y-auto border rounded-md p-2 space-y-2 text-sm">
                      {vacations.length === 0 ? (
                        <span className="text-muted-foreground">Keine Urlaube geladen.</span>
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
                      Verknüpfungen ergänzen
                    </Label>
                    <DetailHint>
                      Wenn Sie nur einzelne Urlaube sichern und weder „Packlisten-Grundlagen“ noch
                      „Ausrüstung“ anhaken, werden fehlende referenzierte Daten automatisch mitgeliefert.
                      Dasselbe gilt für „Wartung &amp; Verbrauch“: zugeordnete Gegenstände und
                      Transportmittel werden mit exportiert.
                    </DetailHint>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Ergänzt nötige Ausrüstung und Struktur, wenn Sie nur einzelne Urlaube sichern.
                  </p>
                </div>
              </div>

              <Button onClick={runExport} disabled={busy} className="gap-2">
                <Download className="h-4 w-4" />
                {busy
                  ? 'Export…'
                  : includeR2Photos
                    ? 'Sicherung mit Bildern laden'
                    : 'Sicherung herunterladen'}
              </Button>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <div className="flex items-center gap-1.5">
                <CardTitle>Camping-Fotos verkleinern</CardTitle>
                <DetailHint>
                  Vorhandene Fotos werden neu komprimiert (WebP, kleinere Kantenlänge). Sehr große Bilder
                  können übersprungen werden. Neue Uploads bleiben unverändert bei höherer Qualität. Der
                  Probelauf zählt nur Einträge; die echte Komprimierung läuft in mehreren Schritten und
                  kann etwas dauern.
                </DetailHint>
              </div>
              <CardDescription>
                Vorhandene Campingplatz-Fotos neu komprimieren, um Speicherplatz zu sparen.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <ReoptimizeFotosButton disabled={busy} />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <div className="flex items-center gap-1.5">
                <CardTitle>Import</CardTitle>
                <DetailHint>
                  Technisch: Zusammenführung per ID (bestehende Zeilen werden überschrieben, fehlende
                  ergänzt). Es werden keine Zeilen automatisch gelöscht. ZIP mit Bildern und reine
                  Textdatei werden automatisch erkannt.
                </DetailHint>
              </div>
              <CardDescription>
                Vorhandene Einträge mit gleicher ID werden aktualisiert; nichts wird automatisch gelöscht.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <ImportFileControls
                busy={busy}
                onDryRun={(file) => runImport(true, file)}
                onImport={(file) => {
                  if (
                    typeof window !== 'undefined' &&
                    !window.confirm(
                      'Import wirklich ausführen? Überschreibt Datensätze mit gleicher ID.'
                    )
                  ) {
                    return
                  }
                  runImport(false, file)
                }}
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

async function parseFetchJson(
  res: Response
): Promise<{ ok: true; json: Record<string, unknown> } | { ok: false; message: string }> {
  const ct = res.headers.get('content-type') || ''
  const text = await res.text()
  if (!ct.includes('application/json')) {
    const htmlish = /<!\s*DOCTYPE/i.test(text)
    return {
      ok: false,
      message: htmlish
        ? `Die Server-Antwort ist HTML (${res.status}), kein JSON — oft Worker-Zeitüberschreitung, Routing oder eine zwischengeschaltete Zwischenspeicherung (z. B. Service Worker). Ein Neuladen ohne Cache kann helfen; nach Deploy die neue Service-Worker-Version abwarten.`
        : `Unerwartete Antwort (${res.status}), kein JSON: ${text.slice(0, 200)}`,
    }
  }
  try {
    return { ok: true, json: JSON.parse(text) as Record<string, unknown> }
  } catch (e) {
    return {
      ok: false,
      message: `Antwort ist kein gültiges JSON: ${e instanceof Error ? e.message : String(e)}`,
    }
  }
}

function ReoptimizeFotosButton({ disabled }: { disabled: boolean }) {
  const [loading, setLoading] = useState(false)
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
        setReport(parsed.message)
        return
      }
      const root = parsed.json
      const err = typeof root.error === 'string' ? root.error : null
      if (!res.ok) {
        setReport(err ?? `Fehler (${res.status})`)
        return
      }
      const data = root.data as Record<string, unknown> | undefined
      const total = typeof data?.total === 'number' ? data.total : 0
      const batchesNeeded = typeof data?.batchesNeeded === 'number' ? data.batchesNeeded : 0
      const batchSize = typeof data?.batchSize === 'number' ? data.batchSize : 0
      const enc = data?.reoptimizeEncode as { maxEdge?: number; webpQuality?: number } | undefined
      const encTxt =
        enc && typeof enc.maxEdge === 'number' && typeof enc.webpQuality === 'number'
          ? ` WebP für den Nachlauf: max. ${enc.maxEdge}px, Qualität ${enc.webpQuality}%.`
          : ''
      const mpLim = typeof data?.maxDecodeMegapixels === 'number' ? data.maxDecodeMegapixels : undefined
      const mpTxt =
        typeof mpLim === 'number'
          ? ` Dekodierung: große JPG/PNG über ~${mpLim} MP werden übersprungen.`
          : ''
      const note = typeof data?.note === 'string' ? data.note : ''
      setReport(
        `Probelauf: ${total} Fotos gefunden. Geschätzt ${batchesNeeded} Schritt(e) à bis zu ${batchSize} Foto(s).${encTxt}${mpTxt} ${note}`
      )
    } catch (e) {
      setReport(e instanceof Error ? e.message : String(e))
    } finally {
      setLoading(false)
    }
  }

  const runFull = async () => {
    if (
      typeof window !== 'undefined' &&
      !window.confirm(
        'Alle vorhandenen Camping-Fotos in mehreren Schritten neu komprimieren? Bestehende Bilddateien werden überschrieben.'
      )
    ) {
      return
    }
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
          setReport(parsed.message)
          return
        }
        const root = parsed.json
        if (!res.ok) {
          setReport(typeof root.error === 'string' ? root.error : `Fehler (${res.status})`)
          return
        }
        const data = root.data as Record<string, unknown> | undefined
        if (!data) {
          setReport('Antwort ohne data-Feld.')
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
          `Komprimierung … Schritt ${rounds}. Bereits erfolgreich optimiert (Summe): ${processedSum}${totalRows ? ` von maximal ${totalRows} Einträgen` : ''}.`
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
          ? ` Hinweise (${errAcc.length}): ${errAcc.slice(0, errPreview).join('; ')}${
              errAcc.length > errPreview ? ` … und ${errAcc.length - errPreview} weitere.` : ''
            }`
          : ''
      const noneWritten =
        processedSum === 0 && rounds > 0
          ? ' Kein Bild wurde erfolgreich nach WebP geschrieben — alle Einträge wurden übersprungen oder sind fehlgeschlagen (Details in den Hinweisen).'
          : ''

      setReport(
        `Fertig nach ${rounds} Schritt(en). Optimiert: ${processedSum}.${noneWritten} Größe vorher: ${bytesBeforeSum} Bytes → nachher: ${bytesAfterSum} Bytes.${errTail}`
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
          Probelauf
        </Button>
        <Button type="button" disabled={disabled || loading} onClick={() => void runFull()}>
          Bestand neu komprimieren
        </Button>
      </div>
      {report && <p className="text-xs text-muted-foreground whitespace-pre-wrap">{report}</p>}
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
  const [file, setFile] = useState<File | null>(null)
  return (
    <div className="flex flex-wrap gap-3 items-center">
      <label className="flex items-center gap-2 cursor-pointer">
        <span className="text-sm sr-only">Backup-Datei</span>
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
        Probelauf
      </Button>
      <Button variant="default" disabled={busy} className="gap-2" onClick={() => onImport(file)}>
        Importieren
      </Button>
    </div>
  )
}
