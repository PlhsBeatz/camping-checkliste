'use client'

import { useMemo, useState, useEffect, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { useRegelKurzLabel } from '@/hooks/use-equipment-labels'
import { Label } from '@/components/ui/label'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { ChevronDown, ChevronRight, Plus, Trash2 } from 'lucide-react'
import {
  berechneAnzahl,
  type MengenRegel,
  type MengenRegelTyp,
  type SchwellwertStufe,
} from '@/lib/packing-quantity'

/**
 * Presets decken die häufigsten Camping-Szenarien ab und werden als Chips
 * über dem Regel-Editor angeboten – ein Klick füllt die Felder.
 */
const PRESETS = [
  { key: 'proTag', build: () => ({ typ: 'pro_tag', proTag: 1, reserve: 2, max: 16 }) },
  { key: 'alle3', build: () => ({ typ: 'pro_n_tage', n: 3, max: 4 }) },
  { key: 'woechentlich', build: () => ({ typ: 'pro_woche', proWoche: 1 }) },
  { key: 'ab7', build: () => ({ typ: 'schwellwert', stufen: [{ abTage: 0, menge: 0 }, { abTage: 7, menge: 1 }] }) },
] as const satisfies ReadonlyArray<{ key: string; build: () => MengenRegel }>

/** Reihenfolge der Regeltypen; Texte unter `equipment.regelEditor.typ.*`. */
const TYP_ORDER: MengenRegelTyp[] = ['fest', 'pro_tag', 'pro_n_tage', 'pro_woche', 'schwellwert']

const PREVIEW_DAYS = [3, 7, 14]

interface MengenRegelEditorProps {
  value: MengenRegel | null
  onChange: (value: MengenRegel | null) => void
  /** Wenn true, ist der Kind-Override nicht sinnvoll und wird ausgeblendet (z.B. bei pauschal). */
  kindOverrideDisabled?: boolean
  /** Wird angezeigt statt der Anzahl, wenn kein dynamisches Verhalten aktiv. */
  festesAnzahlPlaceholder?: string
  /** card = eigener Kasten; inline = Link neben der Anzahl; compact = 2 Spalten, Regel darunter */
  variant?: 'card' | 'inline' | 'compact'
  /** Linke Spalte (inline/compact), z. B. Anzahl-Feld */
  leading?: ReactNode
  /** Rechte Spalte bei compact, z. B. Gewicht */
  trailing?: ReactNode
}

/**
 * Editor für dynamische Mengenregeln. Zeigt Typ-Auswahl, passende Felder,
 * optionalen Kind-Override und eine Live-Vorschau für mehrere Reisedauern.
 *
 * Kontrollierte Komponente: `value` ist die aktuelle Regel (oder null für
 * Standard-Verhalten „Fest"-Eingabefeld außerhalb).
 */
export function MengenRegelEditor({
  value,
  onChange,
  kindOverrideDisabled = false,
  variant = 'card',
  leading,
  trailing,
}: MengenRegelEditorProps) {
  const tr = useTranslations('equipment.regelEditor')
  const regelKurzLabel = useRegelKurzLabel()
  const [showKind, setShowKind] = useState<boolean>(!!value?.kind)
  // Editor ist standardmäßig eingeklappt. Wird er bereits mit einer Regel
  // geladen (z.B. Bearbeiten-Dialog), starten wir trotzdem kollabiert – der
  // Nutzer sieht dann das Kurz-Label und öffnet bei Bedarf gezielt.
  const [expanded, setExpanded] = useState<boolean>(false)

  useEffect(() => {
    if (!value?.kind) return
    setShowKind(true)
  }, [value?.kind])

  const typ: MengenRegelTyp = value?.typ ?? 'fest'

  const handleTypChange = (nextTyp: MengenRegelTyp) => {
    if (nextTyp === typ) return
    onChange(defaultRegel(nextTyp))
  }

  const kurzLabel = regelKurzLabel(value)
  const triggerLabel = value
    ? tr('triggerWithRule', { rule: kurzLabel })
    : tr('triggerOptional')

  const fields = (
        <div
          className={
            variant === 'inline' || variant === 'compact'
              ? 'space-y-3 px-3 py-3'
              : 'space-y-3 px-3 pb-3 pt-1'
          }
        >
          {/* Preset-Chips */}
      <div className="flex flex-wrap gap-1.5">
        {PRESETS.map((p) => (
          <button
            key={p.key}
            type="button"
            onClick={() => onChange(p.build())}
            className="text-xs px-2 py-1 rounded-full border border-border/60 bg-background hover:bg-muted"
          >
            {tr(`preset.${p.key}`)}
          </button>
        ))}
        {value && (
          <button
            type="button"
            onClick={() => {
              setShowKind(false)
              onChange(null)
            }}
            className="text-xs px-2 py-1 rounded-full border border-border/60 bg-background hover:bg-muted text-muted-foreground"
          >
            {tr('removeRule')}
          </button>
        )}
      </div>

      {/* Typ-Auswahl */}
      <div>
        <Label className="text-xs">{tr('regelTyp')}</Label>
        <Select value={typ} onValueChange={(v) => handleTypChange(v as MengenRegelTyp)}>
          <SelectTrigger>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {TYP_ORDER.map((typKey) => (
              <SelectItem key={typKey} value={typKey}>
                {tr(`typ.${typKey}`)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {/* Felder je nach Typ */}
      {value && <RegelFelder value={value} onChange={onChange} isKind={false} />}

      {/* Kind-Override */}
      {value && !kindOverrideDisabled && (
        <Collapsible open={showKind} onOpenChange={setShowKind}>
          <CollapsibleTrigger asChild>
            <button
              type="button"
              className="w-full flex items-center justify-between text-xs text-muted-foreground px-2 py-1.5 rounded hover:bg-muted/40"
            >
              <span className="flex items-center gap-1.5">
                {showKind ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
                {tr('kindOverride')}
              </span>
              {value.kind && <span className="text-[10px] italic">{tr('kindActive')}</span>}
            </button>
          </CollapsibleTrigger>
          <CollapsibleContent>
            <div className="mt-2 space-y-2 border-l-2 border-border/60 pl-3">
              <p className="text-[11px] text-muted-foreground">
                {tr('kindHint')}
              </p>
              <RegelFelder value={value} onChange={onChange} isKind={true} />
              {value.kind && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    const { kind: _ignored, ...rest } = value
                    void _ignored
                    onChange(rest as MengenRegel)
                  }}
                >
                  {tr('removeKind')}
                </Button>
              )}
            </div>
          </CollapsibleContent>
        </Collapsible>
      )}

      {/* Live-Vorschau */}
      {value && <RegelVorschau regel={value} />}
        </div>
  )

  if (variant === 'inline') {
    return (
      <Collapsible open={expanded} onOpenChange={setExpanded} className="space-y-2">
        <div className="flex items-end gap-3">
          {leading}
          <CollapsibleTrigger asChild>
            <button
              type="button"
              className="shrink-0 pb-2.5 text-xs text-muted-foreground hover:text-foreground"
            >
              {triggerLabel}
            </button>
          </CollapsibleTrigger>
        </div>
        <CollapsibleContent>
          <div className="rounded-md border border-border/60 bg-muted/20">{fields}</div>
        </CollapsibleContent>
      </Collapsible>
    )
  }

  if (variant === 'compact') {
    return (
      <Collapsible open={expanded} onOpenChange={setExpanded} className="space-y-2">
        <div className="grid grid-cols-2 gap-4">
          <div className="min-w-0 space-y-1">
            {leading}
            <CollapsibleTrigger asChild>
              <button
                type="button"
                className="text-left text-xs text-muted-foreground hover:text-foreground"
              >
                {triggerLabel}
              </button>
            </CollapsibleTrigger>
          </div>
          <div className="min-w-0">{trailing}</div>
        </div>
        <CollapsibleContent>
          <div className="rounded-md border border-border/60 bg-muted/20">{fields}</div>
        </CollapsibleContent>
      </Collapsible>
    )
  }

  return (
    <Collapsible
      open={expanded}
      onOpenChange={setExpanded}
      className="rounded-md border border-border/60 bg-muted/20"
    >
      <CollapsibleTrigger asChild>
        <button
          type="button"
          className="w-full flex items-center justify-between gap-2 px-3 py-2 text-left hover:bg-muted/30 rounded-md"
        >
          <span className="flex items-center gap-1.5 min-w-0">
            {expanded ? (
              <ChevronDown className="h-4 w-4 flex-shrink-0" />
            ) : (
              <ChevronRight className="h-4 w-4 flex-shrink-0" />
            )}
            <span className="text-sm font-medium">{tr('title')}</span>
            {value ? (
              <span className="text-xs text-muted-foreground truncate">
                {tr('withRule', { rule: kurzLabel })}
              </span>
            ) : (
              <span className="text-xs text-muted-foreground truncate">{tr('optional')}</span>
            )}
          </span>
        </button>
      </CollapsibleTrigger>
      <CollapsibleContent>{fields}</CollapsibleContent>
    </Collapsible>
  )
}

function defaultRegel(typ: MengenRegelTyp): MengenRegel {
  switch (typ) {
    case 'fest':
      return { typ: 'fest', anzahl: 1 }
    case 'pro_tag':
      return { typ: 'pro_tag', proTag: 1, reserve: 0 }
    case 'pro_n_tage':
      return { typ: 'pro_n_tage', n: 3 }
    case 'pro_woche':
      return { typ: 'pro_woche', proWoche: 1 }
    case 'schwellwert':
      return { typ: 'schwellwert', stufen: [{ abTage: 0, menge: 0 }] }
  }
}

function RegelFelder({
  value,
  onChange,
  isKind,
}: {
  value: MengenRegel
  onChange: (v: MengenRegel) => void
  isKind: boolean
}) {
  const tr = useTranslations('equipment.regelEditor')
  const asAdult = (base: number | undefined) =>
    base !== undefined ? tr('asAdult', { value: base }) : tr('asAdultNoValue')
  // Im Kind-Modus werden Änderungen in value.kind geschrieben; sonst direkt.
  const update = (patch: Partial<MengenRegel>) => {
    if (!isKind) {
      onChange({ ...value, ...patch } as MengenRegel)
      return
    }
    const kindPatch = { ...(value.kind ?? {}), ...patch }
    onChange({ ...value, kind: kindPatch } as MengenRegel)
  }

  const effectiveValue = isKind ? ((value.kind ?? {}) as Partial<MengenRegel>) : value

  switch (value.typ) {
    case 'fest': {
      const v = effectiveValue as Partial<{ anzahl: number }>
      return (
        <div className="grid grid-cols-2 gap-2">
          <NumberField
            label={tr('anzahl')}
            value={v.anzahl}
            placeholder={
              isKind
                ? tr('asAdultLong', {
                    value: (value as Extract<MengenRegel, { typ: 'fest' }>).anzahl,
                  })
                : undefined
            }
            onChange={(n) => update({ anzahl: n } as Partial<MengenRegel>)}
            allowEmpty={isKind}
          />
        </div>
      )
    }
    case 'pro_tag': {
      const v = effectiveValue as Partial<{ proTag: number; reserve: number; max: number }>
      const base = value
      return (
        <div className="grid grid-cols-3 gap-2">
          <NumberField
            label={tr('proTag')}
            step={0.5}
            value={v.proTag}
            placeholder={isKind ? asAdult(base.proTag) : undefined}
            onChange={(n) => update({ proTag: n } as Partial<MengenRegel>)}
            allowEmpty={isKind}
          />
          <NumberField
            label={tr('reserve')}
            value={v.reserve}
            placeholder={isKind ? asAdult(base.reserve) : undefined}
            onChange={(n) => update({ reserve: n } as Partial<MengenRegel>)}
            allowEmpty={isKind}
          />
          <NumberField
            label={tr('max')}
            value={v.max}
            placeholder={isKind ? asAdult(base.max) : tr('noMax')}
            onChange={(n) => update({ max: n } as Partial<MengenRegel>)}
            allowEmpty
          />
        </div>
      )
    }
    case 'pro_n_tage': {
      const v = effectiveValue as Partial<{ n: number; reserve: number; max: number }>
      const base = value
      return (
        <div className="grid grid-cols-3 gap-2">
          <NumberField
            label={tr('alleNTage')}
            value={v.n}
            placeholder={isKind ? asAdult(base.n) : undefined}
            onChange={(n) => update({ n } as Partial<MengenRegel>)}
            allowEmpty={isKind}
          />
          <NumberField
            label={tr('reserve')}
            value={v.reserve}
            placeholder={isKind ? asAdult(base.reserve ?? 0) : '0'}
            onChange={(n) => update({ reserve: n } as Partial<MengenRegel>)}
            allowEmpty={isKind}
          />
          <NumberField
            label={tr('max')}
            value={v.max}
            placeholder={isKind ? asAdult(base.max) : tr('noMax')}
            onChange={(n) => update({ max: n } as Partial<MengenRegel>)}
            allowEmpty
          />
        </div>
      )
    }
    case 'pro_woche': {
      const v = effectiveValue as Partial<{ proWoche: number; reserve: number; max: number }>
      const base = value
      return (
        <div className="grid grid-cols-3 gap-2">
          <NumberField
            label={tr('proWoche')}
            value={v.proWoche}
            placeholder={isKind ? asAdult(base.proWoche) : undefined}
            onChange={(n) => update({ proWoche: n } as Partial<MengenRegel>)}
            allowEmpty={isKind}
          />
          <NumberField
            label={tr('reserve')}
            value={v.reserve}
            placeholder={isKind ? asAdult(base.reserve ?? 0) : '0'}
            onChange={(n) => update({ reserve: n } as Partial<MengenRegel>)}
            allowEmpty={isKind}
          />
          <NumberField
            label={tr('max')}
            value={v.max}
            placeholder={isKind ? asAdult(base.max) : tr('noMax')}
            onChange={(n) => update({ max: n } as Partial<MengenRegel>)}
            allowEmpty
          />
        </div>
      )
    }
    case 'schwellwert': {
      const stufen = isKind
        ? (effectiveValue as Partial<{ stufen: SchwellwertStufe[] }>).stufen ?? []
        : value.stufen
      const setStufen = (next: SchwellwertStufe[]) => {
        if (!isKind) {
          onChange({ ...value, stufen: next })
          return
        }
        onChange({ ...value, kind: { stufen: next } })
      }
      return (
        <div className="space-y-2">
          <Label className="text-xs">{tr('stufen')}</Label>
          {stufen.length === 0 && isKind && (
            <p className="text-[11px] text-muted-foreground">{tr('noKindStufen')}</p>
          )}
          {stufen.map((stufe, idx) => (
            <div key={idx} className="flex items-end gap-2">
              <NumberField
                label={idx === 0 ? tr('abTag') : undefined}
                value={stufe.abTage}
                onChange={(n) => {
                  const next = stufen.map((s, i) => (i === idx ? { ...s, abTage: n ?? 0 } : s))
                  setStufen(next)
                }}
              />
              <NumberField
                label={idx === 0 ? tr('menge') : undefined}
                value={stufe.menge}
                onChange={(n) => {
                  const next = stufen.map((s, i) => (i === idx ? { ...s, menge: n ?? 0 } : s))
                  setStufen(next)
                }}
              />
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={() => setStufen(stufen.filter((_, i) => i !== idx))}
                className="h-9 w-9"
                aria-label={tr('removeStufe')}
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            </div>
          ))}
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              const lastAb = stufen.length > 0 ? stufen[stufen.length - 1]!.abTage : 0
              setStufen([...stufen, { abTage: lastAb + 7, menge: 1 }])
            }}
          >
            <Plus className="h-3.5 w-3.5 mr-1" />
            {tr('addStufe')}
          </Button>
        </div>
      )
    }
  }
}

function NumberField({
  label,
  value,
  onChange,
  placeholder,
  step,
  allowEmpty,
}: {
  label?: string
  value: number | undefined
  onChange: (n: number | undefined) => void
  placeholder?: string
  step?: number
  allowEmpty?: boolean
}) {
  return (
    <div>
      {label && <Label className="text-xs">{label}</Label>}
      <Input
        type="number"
        inputMode="numeric"
        min={0}
        step={step ?? 1}
        value={value === undefined || value === null ? '' : String(value)}
        placeholder={placeholder}
        onChange={(e) => {
          const raw = e.target.value
          if (raw === '') {
            onChange(allowEmpty ? undefined : 0)
            return
          }
          const n = Number(raw)
          if (Number.isNaN(n)) return
          onChange(n)
        }}
      />
    </div>
  )
}

function RegelVorschau({ regel }: { regel: MengenRegel }) {
  const tr = useTranslations('equipment.regelEditor')
  const rows = useMemo(() => {
    return PREVIEW_DAYS.map((tage) => ({
      tage,
      erwachsener: berechneAnzahl(regel, tage, false),
      kind: regel.kind ? berechneAnzahl(regel, tage, true) : null,
    }))
  }, [regel])

  const hasKind = rows.some((r) => r.kind !== null)

  return (
    <div className="rounded-md bg-background border border-border/60 p-2">
      <div className="text-[11px] font-medium text-muted-foreground mb-1">{tr('vorschau')}</div>
      <div className="grid grid-cols-[auto_1fr_1fr] gap-x-3 gap-y-0.5 text-xs">
        <div className="text-muted-foreground">{tr('tage')}</div>
        <div className="text-muted-foreground">{tr('erwachsener')}</div>
        <div className="text-muted-foreground">{hasKind ? tr('kind') : ''}</div>
        {rows.map((r) => (
          <div key={r.tage} className="contents">
            <div>{r.tage}</div>
            <div className="font-medium">{r.erwachsener}</div>
            <div className="font-medium">{r.kind ?? (hasKind ? '—' : '')}</div>
          </div>
        ))}
      </div>
    </div>
  )
}
