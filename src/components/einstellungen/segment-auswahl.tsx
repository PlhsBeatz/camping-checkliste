'use client'

import * as RadioGroupPrimitive from '@radix-ui/react-radio-group'
import { Check, type LucideIcon } from 'lucide-react'
import { cn } from '@/lib/utils'

interface SegmentAuswahlProps<T extends string> {
  optionen: readonly { value: T; label: string; icon: LucideIcon }[]
  /** `null`, solange der gespeicherte Wert noch nicht bekannt ist: gleich groß, aber ohne Auswahl */
  wert: T | null
  onWertChange: (wert: T) => void
  'aria-labelledby': string
  'aria-describedby': string
}

/** Drei Möglichkeiten nebeneinander; die Auswahl ist grün mit Haken (#522). */
export function SegmentAuswahl<T extends string>({ optionen, wert, onWertChange, ...aria }: SegmentAuswahlProps<T>) {
  return (
    <RadioGroupPrimitive.Root
      {...aria}
      value={wert ?? ''}
      onValueChange={(next) => onWertChange(next as T)}
      disabled={wert === null}
      orientation="horizontal"
      className="grid w-full grid-cols-3 gap-0.5 rounded-lg border border-border bg-muted p-1 sm:w-80"
    >
      {optionen.map(({ value, label, icon: Icon }) => {
        const gewaehlt = wert === value
        const Symbol = gewaehlt ? Check : Icon
        return (
          <RadioGroupPrimitive.Item
            key={value}
            value={value}
            className={cn(
              'flex h-10 min-w-0 items-center justify-center gap-1 rounded-md border border-transparent text-sm sm:gap-1.5 sm:px-1 font-medium transition-colors',
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background',
              gewaehlt
                ? 'bg-primary text-white shadow-sm dark:border-[hsl(var(--brand-green-heading))]'
                : 'text-foreground hover:bg-card'
            )}
          >
            <Symbol className="h-4 w-4 shrink-0" aria-hidden />
            <span className="truncate">{label}</span>
          </RadioGroupPrimitive.Item>
        )
      })}
    </RadioGroupPrimitive.Root>
  )
}
