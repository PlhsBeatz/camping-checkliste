'use client'

import { useCallback, useId, useState } from 'react'
import { cn } from '@/lib/utils'

/**
 * Fehlende oder falsche Angaben direkt am Feld (docs/DESIGN.md, „Meldungen“):
 * `melde({ titel: '…' })` zeigt den Text, springt zum ersten Feld und färbt dessen Rand.
 * Felder binden `{...feld('titel')}` ein, darunter steht `<FeldFehler {...meldung('titel')} />`.
 * Tippen löscht den Hinweis; Auswahlfelder rufen nach der Wahl `leere('…')` auf.
 */
export function useFeldFehler<F extends string>() {
  const basis = useId()
  const [fehler, setFehler] = useState<Partial<Record<F, string>>>({})

  const leere = useCallback((name?: F) => {
    setFehler((alt) => {
      if (!name) return Object.keys(alt).length === 0 ? alt : {}
      if (!alt[name]) return alt
      const neu = { ...alt }
      delete neu[name]
      return neu
    })
  }, [])

  const melde = useCallback(
    (neu: Partial<Record<F, string>>) => {
      setFehler(neu)
      const erstes = Object.keys(neu)[0]
      if (!erstes) return
      // Erst zeichnen lassen: Der Dialog springt womöglich noch in den passenden Bereich
      setTimeout(() => {
        const el = document.querySelector<HTMLElement>(`[data-feld="${basis}${erstes}"]`)
        el?.scrollIntoView({ block: 'center' })
        el?.focus({ preventScroll: true })
      }, 50)
    },
    [basis]
  )

  const feld = (name: F) => ({
    'data-feld': `${basis}${name}`,
    'aria-invalid': fehler[name] ? true : undefined,
    'aria-describedby': fehler[name] ? `${basis}${name}-fehler` : undefined,
    onInput: () => leere(name),
  })

  const meldung = (name: F) => ({ id: `${basis}${name}-fehler`, text: fehler[name] })

  return { melde, leere, feld, meldung }
}

/** Was ein Formular-Baustein braucht, wenn der Hook im Dialog darüber liegt */
export type FeldBindung<F extends string> = Pick<ReturnType<typeof useFeldFehler<F>>, 'feld' | 'meldung' | 'leere'>

export function FeldFehler({ id, text, className }: { id: string; text?: string; className?: string }) {
  if (!text) return null
  return (
    <p id={id} role="alert" className={cn('mt-1 text-sm text-destructive', className)}>
      {text}
    </p>
  )
}
