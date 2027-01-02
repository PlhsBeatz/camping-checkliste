'use client'

import { useId, type ReactNode } from 'react'
import * as RadioGroupPrimitive from '@radix-ui/react-radio-group'
import { Check, type LucideIcon } from 'lucide-react'
import { Checkbox } from '@/components/ui/checkbox'
import { Switch } from '@/components/ui/switch'
import { cn } from '@/lib/utils'

const FOKUS =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background'

/** Wenige Möglichkeiten nebeneinander, die Auswahl ist grün. */
export function SegmentZeile<T extends string>({
  label,
  optionen,
  wert,
  onWertChange,
}: {
  label: string
  optionen: readonly { value: T; label: string }[]
  wert: T
  onWertChange: (wert: T) => void
}) {
  return (
    <div className="space-y-1.5">
      <div className="text-sm font-medium" aria-hidden>
        {label}
      </div>
      <RadioGroupPrimitive.Root
        aria-label={label}
        value={wert}
        onValueChange={(next) => onWertChange(next as T)}
        orientation="horizontal"
        className="flex gap-0.5 rounded-lg bg-muted p-1"
      >
        {optionen.map((o) => (
          <RadioGroupPrimitive.Item
            key={o.value}
            value={o.value}
            className={cn(
              'min-h-10 min-w-0 flex-1 rounded-md px-1 text-sm font-medium leading-tight transition-colors hover:bg-card',
              'data-[state=checked]:bg-primary data-[state=checked]:text-white',
              FOKUS
            )}
          >
            {o.label}
          </RadioGroupPrimitive.Item>
        ))}
      </RadioGroupPrimitive.Root>
    </div>
  )
}

/** Möglichkeiten mit Erklärung untereinander, damit der Unterschied ohne Aufklappen zu sehen ist. */
export function AuswahlListe<T extends string>({
  label,
  optionen,
  wert,
  onWertChange,
  zweispaltig = false,
}: {
  label: string
  /** Mit Symbol steht dieses statt des Auswahlkreises, die Wahl zeigt dann ein Haken rechts. */
  optionen: readonly { value: T; label: string; beschreibung: string; icon?: LucideIcon }[]
  wert: T
  onWertChange: (wert: T) => void
  /** Ab `md` je zwei nebeneinander */
  zweispaltig?: boolean
}) {
  return (
    // `h-full` und gleich hohe Zeilen: Listen nebeneinander enden auf einer Höhe
    <div className="flex h-full flex-col gap-1.5">
      <div className="text-sm font-medium" aria-hidden>
        {label}
      </div>
      <RadioGroupPrimitive.Root
        aria-label={label}
        value={wert}
        onValueChange={(next) => onWertChange(next as T)}
        className={cn('grid flex-1 gap-0.5 rounded-lg border border-subtle p-1', zweispaltig && 'md:grid-cols-2')}
      >
        {optionen.map((o) => (
          <RadioGroupPrimitive.Item
            key={o.value}
            value={o.value}
            aria-label={o.label}
            className={cn(
              'group flex items-start gap-3 rounded-md px-3 text-left transition-colors hover:bg-muted data-[state=checked]:bg-brand-muted',
              o.icon ? 'min-h-12 py-1.5' : 'min-h-14 py-2.5',
              FOKUS
            )}
          >
            {o.icon ? (
              <o.icon className="h-5 w-5 shrink-0 self-center" aria-hidden />
            ) : (
            <span
              aria-hidden
              className="mt-0.5 flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full border border-muted-foreground group-data-[state=checked]:border-primary dark:group-data-[state=checked]:border-foreground"
            >
              <RadioGroupPrimitive.Indicator className="h-2.5 w-2.5 rounded-full bg-primary dark:bg-foreground" />
            </span>
            )}
            <span className={cn('min-w-0 flex-1', o.icon && 'self-center')}>
              <span className="block text-sm font-semibold leading-snug">{o.label}</span>
              <span className={cn('block text-muted-foreground', o.icon ? 'text-[13px] leading-snug' : 'text-sm')}>
                {o.beschreibung}
              </span>
            </span>
            {o.icon && (
              <span className="flex h-5 w-5 shrink-0 self-center" aria-hidden>
                <RadioGroupPrimitive.Indicator>
                  <Check className="h-5 w-5" />
                </RadioGroupPrimitive.Indicator>
              </span>
            )}
          </RadioGroupPrimitive.Item>
        ))}
      </RadioGroupPrimitive.Root>
    </div>
  )
}

/** Voneinander unabhängige Schalter mit Erklärung, passend neben einer `AuswahlListe`. */
export function SchalterListe({
  label,
  schalter,
}: {
  label: string
  schalter: readonly {
    label: string
    beschreibung: string
    icon: LucideIcon
    checked: boolean
    onCheckedChange: (checked: boolean) => void
  }[]
}) {
  const id = useId()
  return (
    <div className="flex h-full flex-col gap-1.5">
      <div className="text-sm font-medium" aria-hidden>
        {label}
      </div>
      <div role="group" aria-label={label} className="grid flex-1 gap-0.5 rounded-lg border border-subtle p-1">
        {schalter.map((s, i) => (
          <label
            key={s.label}
            htmlFor={`${id}-${i}`}
            className="flex min-h-12 cursor-pointer items-center gap-3 rounded-md px-3 py-1.5 transition-colors hover:bg-muted"
          >
            <s.icon className="h-5 w-5 shrink-0" aria-hidden />
            <span className="min-w-0 flex-1">
              <span id={`${id}-${i}-name`} className="block text-sm font-semibold leading-snug">
                {s.label}
              </span>
              <span id={`${id}-${i}-text`} className="block text-[13px] leading-snug text-muted-foreground">
                {s.beschreibung}
              </span>
            </span>
            <Switch
              id={`${id}-${i}`}
              aria-labelledby={`${id}-${i}-name`}
              aria-describedby={`${id}-${i}-text`}
              checked={s.checked}
              onCheckedChange={s.onCheckedChange}
            />
          </label>
        ))}
      </div>
    </div>
  )
}

/** Runder Chip mit Haken für Mehrfachauswahl (Personen, Tags, Fahrzeuge). */
export function AuswahlChip({
  id,
  checked,
  onCheckedChange,
  children,
}: {
  id?: string
  checked: boolean
  onCheckedChange: (checked: boolean) => void
  children: ReactNode
}) {
  return (
    <label
      className={cn(
        'inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-full border px-3 text-sm transition-colors',
        checked ? 'border-primary bg-primary text-white' : 'border-border bg-card hover:bg-muted'
      )}
    >
      <Checkbox
        id={id}
        checked={checked}
        onCheckedChange={(c) => onCheckedChange(c === true)}
        className={cn('h-4 w-4 shrink-0', checked && 'border-white')}
      />
      {children}
    </label>
  )
}

/** Haken mit Text als eigene, gut tippbare Zeile. */
export function HakenZeile({
  id,
  checked,
  onCheckedChange,
  children,
}: {
  id: string
  checked: boolean
  onCheckedChange: (checked: boolean) => void
  children: ReactNode
}) {
  return (
    <label htmlFor={id} className="flex min-h-11 cursor-pointer items-center gap-3 text-sm">
      <Checkbox
        id={id}
        checked={checked}
        onCheckedChange={(c) => onCheckedChange(c === true)}
        className="h-5 w-5 shrink-0"
      />
      <span className="min-w-0">{children}</span>
    </label>
  )
}
