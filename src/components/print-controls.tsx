'use client'

/**
 * Bedienelemente der Druckansichten (#325): Voreinstellungen, Layout-Optionen, Drucken.
 * Alles `print:hidden` – gedruckt wird nur die Vorschau.
 */
import { useState, type ReactNode } from 'react'
import { Printer, Save, Trash2 } from 'lucide-react'
import { BackLink } from '@/components/back-link'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import type { PrintLayout } from '@/lib/print-document'
import type { PrintPreset } from '@/lib/packliste-print'

export function PrintSwitch({
  id,
  label,
  checked,
  onChange,
}: {
  id: string
  label: string
  checked: boolean
  onChange: (v: boolean) => void
}) {
  return (
    <div className="flex items-center gap-2">
      <Switch id={id} checked={checked} onCheckedChange={onChange} />
      <Label htmlFor={id} className="text-sm font-normal">
        {label}
      </Label>
    </div>
  )
}

export function PrintSelect<V extends string>({
  id,
  label,
  value,
  onChange,
  options,
}: {
  id: string
  label: string
  value: V
  onChange: (v: V) => void
  options: { value: V; label: string }[]
}) {
  return (
    <div className="space-y-1 min-w-0">
      <Label htmlFor={id} className="text-xs text-muted-foreground">
        {label}
      </Label>
      <Select value={value} onValueChange={(v) => onChange(v as V)}>
        <SelectTrigger id={id} className="h-9">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map((o) => (
            <SelectItem key={o.value} value={o.value}>
              {o.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  )
}

type ToolbarProps<T> = {
  backHref: string
  backLabel: string
  presets: PrintPreset<T>[]
  activePresetId: string | null
  onApplyPreset: (id: string) => void
  onSavePreset: (name: string) => void
  onDeletePreset: (id: string) => void
  canPrint: boolean
  children: ReactNode
}

export function PrintControls<T>({
  backHref,
  backLabel,
  presets,
  activePresetId,
  onApplyPreset,
  onSavePreset,
  onDeletePreset,
  canPrint,
  children,
}: ToolbarProps<T>) {
  const [saving, setSaving] = useState(false)
  const [name, setName] = useState('')
  const active = presets.find((p) => p.id === activePresetId)

  return (
    <div className="space-y-4 print:hidden">
      <div className="flex flex-wrap items-center gap-3">
        <BackLink href={backHref} label={backLabel} />
        <Button type="button" className="ml-auto" onClick={() => window.print()} disabled={!canPrint}>
          <Printer className="h-4 w-4 mr-2" aria-hidden />
          Drucken / PDF
        </Button>
      </div>

      <section
        aria-label="Druckoptionen"
        className="rounded-xl border border-subtle bg-card shadow-sm p-4 space-y-4"
      >
        <div className="flex flex-wrap items-end gap-2">
          <div className="space-y-1 min-w-[12rem] flex-1 sm:flex-none">
            <Label htmlFor="print-preset" className="text-xs text-muted-foreground">
              Voreinstellung
            </Label>
            <Select value={activePresetId ?? ''} onValueChange={onApplyPreset}>
              <SelectTrigger id="print-preset" className="h-9">
                <SelectValue placeholder="Eigene Auswahl" />
              </SelectTrigger>
              <SelectContent>
                {presets.map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    {p.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {active && !active.builtin && (
            <Button
              type="button"
              variant="outline"
              size="icon"
              className="h-9 w-9"
              aria-label={`Voreinstellung „${active.name}“ löschen`}
              onClick={() => onDeletePreset(active.id)}
            >
              <Trash2 className="h-4 w-4" aria-hidden />
            </Button>
          )}
          {saving ? (
            <form
              className="flex items-end gap-2"
              onSubmit={(e) => {
                e.preventDefault()
                onSavePreset(name)
                setSaving(false)
                setName('')
              }}
            >
              <div className="space-y-1">
                <Label htmlFor="print-preset-name" className="text-xs text-muted-foreground">
                  Name
                </Label>
                <Input
                  id="print-preset-name"
                  className="h-9 w-44"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  autoFocus
                  maxLength={40}
                />
              </div>
              <Button type="submit" size="sm" className="h-9" disabled={!name.trim()}>
                Speichern
              </Button>
              <Button type="button" variant="ghost" size="sm" className="h-9" onClick={() => setSaving(false)}>
                Abbrechen
              </Button>
            </form>
          ) : (
            <Button type="button" variant="outline" size="sm" className="h-9" onClick={() => setSaving(true)}>
              <Save className="h-4 w-4 mr-2" aria-hidden />
              Als Voreinstellung speichern
            </Button>
          )}
        </div>
        {children}
      </section>
    </div>
  )
}

/** Layout-Felder, die Packliste und Checklisten teilen. */
export function PrintLayoutFields({
  layout,
  onChange,
  showPersonCheckboxes = false,
}: {
  layout: PrintLayout
  onChange: (patch: Partial<PrintLayout>) => void
  showPersonCheckboxes?: boolean
}) {
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <PrintSelect
          id="print-columns"
          label="Spalten"
          value={String(layout.columns) as '1' | '2'}
          onChange={(v) => onChange({ columns: v === '1' ? 1 : 2 })}
          options={[
            { value: '1', label: 'Einspaltig' },
            { value: '2', label: 'Zweispaltig' },
          ]}
        />
        <PrintSelect
          id="print-blank"
          label="Leerzeilen je Abschnitt"
          value={String(layout.blankLines) as '0' | '3' | '5' | '10'}
          onChange={(v) => onChange({ blankLines: Number(v) })}
          options={[
            { value: '0', label: 'Keine' },
            { value: '3', label: '3' },
            { value: '5', label: '5' },
            { value: '10', label: '10' },
          ]}
        />
      </div>
      <div className="flex flex-wrap gap-x-6 gap-y-2">
        <PrintSwitch
          id="print-large"
          label="Große Schrift"
          checked={layout.large}
          onChange={(large) => onChange({ large })}
        />
        {showPersonCheckboxes && (
          <PrintSwitch
            id="print-person-boxes"
            label="Checkbox pro Person"
            checked={layout.personCheckboxes}
            onChange={(personCheckboxes) => onChange({ personCheckboxes })}
          />
        )}
      </div>
    </div>
  )
}
