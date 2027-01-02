import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

const TOENE = {
  gruen: 'bg-brand-muted text-brand-heading',
  orange: 'bg-accent-orange-well text-accent-orange',
  rot: 'bg-destructive-well text-destructive',
} as const

export type IconWellTon = keyof typeof TOENE

type BrandIconWellProps = {
  /** Material Icons Ligatur-Name; alternativ `children` (z. B. Lucide). */
  icon?: string
  children?: ReactNode
  /** Destruktiver Hinweis (Wartung kritisch, Gewicht) – kurz für `ton="rot"`. */
  danger?: boolean
  /** Bedeutung: Grün neutral, Orange Warnung, Rot Fehler */
  ton?: IconWellTon
  className?: string
  iconClassName?: string
}

/**
 * Dezenter Brand-Akzent für Overview-/Einstiegs-Icons und Meldungen – ohne Fotos oder Illustrationen.
 */
export function BrandIconWell({
  icon,
  children,
  danger = false,
  ton = danger ? 'rot' : 'gruen',
  className,
  iconClassName,
}: BrandIconWellProps) {
  return (
    <span
      className={cn('inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg', TOENE[ton], className)}
      aria-hidden
    >
      {icon ? (
        <span className={cn('material-icons text-xl leading-none', iconClassName)}>{icon}</span>
      ) : (
        children
      )}
    </span>
  )
}
