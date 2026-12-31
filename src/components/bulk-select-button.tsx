'use client'

import { useState } from 'react'
import { Minus } from 'lucide-react'
import { Haken } from '@/components/haken'
import { cn } from '@/lib/utils'

interface BulkSelectButtonProps {
  /** `mixed`: nur ein Teil einer Gruppe ist ausgewählt */
  selected: boolean | 'mixed'
  onToggle: () => void
  'aria-label': string
  id?: string
  tabIndex?: number
  className?: string
}

/** Runder Auswahlknopf der Mehrfachauswahl (Packliste, Ausrüstung) */
export function BulkSelectButton({ selected, onToggle, id, tabIndex, className, ...aria }: BulkSelectButtonProps) {
  // Der Haken zeichnet sich nur beim Auswählen, nicht wenn eine gewählte Zeile ins Bild kommt
  const [stand, setStand] = useState({ selected, gezeichnet: false })
  if (stand.selected !== selected) setStand({ selected, gezeichnet: selected === true })
  return (
    <button
      type="button"
      id={id}
      aria-pressed={selected}
      aria-label={aria['aria-label']}
      tabIndex={tabIndex}
      onClick={(e) => {
        e.stopPropagation()
        onToggle()
      }}
      className={cn(
        'flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 transition-colors',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1',
        selected ? 'border-primary bg-primary text-white' : 'border-primary/45 bg-card',
        className
      )}
    >
      {selected === 'mixed' ? (
        <Minus className="h-3.5 w-3.5" strokeWidth={3} aria-hidden />
      ) : selected ? (
        <Haken
          className="h-3.5 w-3.5"
          strokeWidth={3}
          strichKlassen={cn(stand.gezeichnet && 'motion-safe:animate-haken-zeichnen')}
        />
      ) : (
        <span className="h-2 w-2 rounded-full bg-primary/30" aria-hidden />
      )}
    </button>
  )
}
