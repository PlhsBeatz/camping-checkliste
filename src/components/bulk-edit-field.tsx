'use client'

import type { ReactNode } from 'react'
import { Checkbox } from '@/components/ui/checkbox'
import { cn } from '@/lib/utils'

interface BulkEditFieldProps {
  label: string
  active: boolean
  onActiveChange: (active: boolean) => void
  disabled?: boolean
  /** Hinweis, der auch ohne Aktivierung sichtbar ist */
  hint?: ReactNode
  /** Bedienung – erscheint erst, wenn das Feld aktiviert ist */
  children?: ReactNode
}

/** Ein Feld der Mehrfachbearbeitung: Nur was hier angehakt ist, wird geändert (Packliste, Ausrüstung). */
export function BulkEditField({ label, active, onActiveChange, disabled, hint, children }: BulkEditFieldProps) {
  return (
    <div className="space-y-2 rounded-lg border border-subtle p-3">
      <label className={cn('flex items-center gap-2', disabled ? 'cursor-not-allowed opacity-60' : 'cursor-pointer')}>
        <Checkbox checked={active} disabled={disabled} onCheckedChange={(c) => onActiveChange(!!c)} />
        <span className="text-sm font-medium">{label}</span>
      </label>
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
      {active && children}
    </div>
  )
}
