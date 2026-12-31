'use client'

import type { ReactNode } from 'react'
import * as RadioGroupPrimitive from '@radix-ui/react-radio-group'
import { Checkbox } from '@/components/ui/checkbox'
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
  optionen: readonly { value: T; label: string; beschreibung: string }[]
  wert: T
  onWertChange: (wert: T) => void
  /** Ab `md` je zwei nebeneinander */
  zweispaltig?: boolean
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
        className={cn('grid gap-0.5 rounded-lg border border-subtle p-1', zweispaltig && 'md:grid-cols-2')}
      >
        {optionen.map((o) => (
          <RadioGroupPrimitive.Item
            key={o.value}
            value={o.value}
            aria-label={o.label}
            className={cn(
              'group flex min-h-14 items-start gap-3 rounded-md px-3 py-2.5 text-left transition-colors hover:bg-muted data-[state=checked]:bg-brand-muted',
              FOKUS
            )}
          >
            <span
              aria-hidden
              className="mt-0.5 flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full border border-muted-foreground group-data-[state=checked]:border-primary dark:group-data-[state=checked]:border-foreground"
            >
              <RadioGroupPrimitive.Indicator className="h-2.5 w-2.5 rounded-full bg-primary dark:bg-foreground" />
            </span>
            <span className="min-w-0">
              <span className="block text-sm font-semibold">{o.label}</span>
              <span className="block text-sm text-muted-foreground">{o.beschreibung}</span>
            </span>
          </RadioGroupPrimitive.Item>
        ))}
      </RadioGroupPrimitive.Root>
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
