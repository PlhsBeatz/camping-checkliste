'use client'

import type { ReactNode } from 'react'
import { Check, type LucideIcon } from 'lucide-react'
import { cn } from '@/lib/utils'

const FOKUS =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background'

/** Auswählbare Fläche: gewählt ist grün mit weißer Schrift, nie nur ein Rahmen */
export function Wahl({
  gewaehlt,
  className,
  children,
  ...rest
}: { gewaehlt: boolean } & Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'type' | 'aria-pressed'>) {
  return (
    <button
      type="button"
      aria-pressed={gewaehlt}
      className={cn(
        'border transition-colors',
        FOKUS,
        gewaehlt
          ? 'border-primary bg-primary text-white dark:border-[hsl(var(--brand-green-heading))]'
          : 'border-input bg-card text-foreground hover:bg-muted',
        className
      )}
      {...rest}
    >
      {children}
    </button>
  )
}

export function WahlHaken({ sichtbar, className }: { sichtbar: boolean; className?: string }) {
  return <Check aria-hidden className={cn('shrink-0', !sichtbar && 'invisible', className)} />
}

export function Symbolkachel({ icon: Icon, className }: { icon: LucideIcon; className?: string }) {
  return (
    <span
      className={cn(
        'flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-brand-muted text-brand-heading',
        className
      )}
    >
      <Icon aria-hidden className="h-6 w-6" />
    </span>
  )
}

export function Flaeche({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cn('rounded-2xl border border-subtle bg-card shadow-sm', className)}>{children}</div>
}
