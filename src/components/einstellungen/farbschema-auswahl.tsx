'use client'

import { useEffect, useState } from 'react'
import * as RadioGroupPrimitive from '@radix-ui/react-radio-group'
import { useTheme } from 'next-themes'
import { useTranslations } from 'next-intl'
import { Check, Monitor, Moon, Sun } from 'lucide-react'
import { cn } from '@/lib/utils'

const FARBSCHEMATA = [
  { value: 'light', icon: Sun },
  { value: 'dark', icon: Moon },
  { value: 'system', icon: Monitor },
] as const

interface FarbschemaAuswahlProps {
  'aria-labelledby': string
  'aria-describedby': string
}

/** Hell, Dunkel und System nebeneinander; die Auswahl ist grün mit Haken (#522). */
export function FarbschemaAuswahl(props: FarbschemaAuswahlProps) {
  const t = useTranslations('theme')
  const { theme, setTheme } = useTheme()
  // Das gespeicherte Farbschema kennt nur der Browser: bis dahin ohne Auswahl, aber gleich groß
  const [mounted, setMounted] = useState(false)
  useEffect(() => setMounted(true), [])

  return (
    <RadioGroupPrimitive.Root
      {...props}
      value={mounted ? (theme ?? 'light') : ''}
      onValueChange={setTheme}
      disabled={!mounted}
      orientation="horizontal"
      className="grid w-full grid-cols-3 gap-1 rounded-lg border border-border bg-muted p-1 sm:w-80"
    >
      {FARBSCHEMATA.map(({ value, icon: Icon }) => {
        const gewaehlt = mounted && (theme ?? 'light') === value
        const Symbol = gewaehlt ? Check : Icon
        return (
          <RadioGroupPrimitive.Item
            key={value}
            value={value}
            className={cn(
              'flex h-10 min-w-0 items-center justify-center gap-1.5 rounded-md border border-transparent px-2 text-sm font-medium transition-colors',
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background',
              gewaehlt
                ? 'bg-primary text-white shadow-sm dark:border-[hsl(var(--brand-green-heading))]'
                : 'text-foreground hover:bg-card'
            )}
          >
            <Symbol className="h-4 w-4 shrink-0" aria-hidden />
            <span className="truncate">{t(value)}</span>
          </RadioGroupPrimitive.Item>
        )
      })}
    </RadioGroupPrimitive.Root>
  )
}
