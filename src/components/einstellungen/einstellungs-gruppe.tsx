'use client'

import { useId, type ReactNode } from 'react'
import { Card } from '@/components/ui/card'
import { Label } from '@/components/ui/label'
import { cn } from '@/lib/utils'

/** Karte mit Überschrift für thematisch zusammengehörige Einstellungen (#522). */
export function EinstellungsGruppe({ titel, children }: { titel: string; children: ReactNode }) {
  const titelId = useId()
  return (
    <section aria-labelledby={titelId}>
      <Card className="min-w-0 px-4 sm:px-6">
        <h2 id={titelId} className="pt-5 text-lg font-semibold leading-none tracking-tight">
          {titel}
        </h2>
        <div className="divide-y divide-border">{children}</div>
      </Card>
    </section>
  )
}

interface ZeilenIds {
  /** Für ein einzelnes Bedienelement wie `Switch` */
  id: string
  /** Für eine Auswahl aus mehreren Elementen (`aria-labelledby`) */
  labelId: string
  textId: string
}

interface EinstellungsZeileProps {
  label: string
  text: string
  /** Auswahl aus mehreren Elementen: steht am Smartphone unter dem Text statt rechts daneben */
  breit?: boolean
  /** Bedienung; die IDs verbinden sie mit Bezeichnung und Erklärung */
  children: (ids: ZeilenIds) => ReactNode
}

/** Eine Einstellung: links Bezeichnung und Erklärung, rechts die Bedienung. */
export function EinstellungsZeile({ label, text, breit = false, children }: EinstellungsZeileProps) {
  const id = useId()
  const labelId = `${id}-label`
  const textId = `${id}-text`
  return (
    <div
      className={cn(
        'flex gap-4 py-4',
        breit ? 'flex-col sm:flex-row sm:items-center sm:justify-between' : 'items-center justify-between'
      )}
    >
      <div className="min-w-0 max-w-2xl space-y-1">
        {breit ? (
          <p id={labelId} className="text-sm font-medium leading-none">
            {label}
          </p>
        ) : (
          <Label id={labelId} htmlFor={id} className="block">
            {label}
          </Label>
        )}
        <p id={textId} className="text-xs text-muted-foreground">
          {text}
        </p>
      </div>
      <div className="shrink-0">{children({ id, labelId, textId })}</div>
    </div>
  )
}
