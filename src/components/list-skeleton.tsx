import type { ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'

/**
 * Rahmen für seitennahe Skeletons (z. B. `UrlaubslisteSkeleton`): Ansage für Screenreader und eine
 * gemeinsame Puls-Animation statt einer je Balken. Reines Markup – kostet weder Requests noch D1.
 */
export function SkeletonBereich({
  label,
  className,
  children,
}: {
  label: string
  className?: string
  children: ReactNode
}) {
  return (
    <div role="status" aria-label={label} aria-busy="true">
      <div aria-hidden className={cn('animate-pulse [&_.animate-pulse]:animate-none', className)}>
        {children}
      </div>
      <span className="sr-only">{label}…</span>
    </div>
  )
}

/** Platzhalter für die Unterzeile im Seitenkopf – gleiche Höhe, damit der Kopf nicht springt */
export function KopfzeileSkeleton() {
  return (
    <div className="py-0.5" aria-hidden>
      <Skeleton className="h-3 w-36 sm:h-4" />
    </div>
  )
}

/** Platzhalter für Text- oder Formularzeilen innerhalb einer Karte, die schon steht */
export function ZeilenSkeleton({ rows = 3, label }: { rows?: number; label: string }) {
  return (
    <SkeletonBereich label={label} className="space-y-4">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="space-y-2">
          <Skeleton className={cn('h-4', i % 2 === 0 ? 'w-1/2' : 'w-2/5')} />
          <Skeleton className={cn('h-3', i % 2 === 0 ? 'w-4/5' : 'w-3/5')} />
        </div>
      ))}
    </SkeletonBereich>
  )
}

export type ListSkeletonProps = {
  /** Anzahl Platzhalter-Zeilen */
  rows?: number
  /** Vorschaubild links (wie `EntityThumb` `sm`) */
  thumb?: boolean
  /** Für Screenreader, z. B. „Campingplätze werden geladen“ */
  label?: string
  className?: string
}

/**
 * Lade-Platzhalter für Entity-Listen – spiegelt `ListTile` (rounded-xl, border-subtle),
 * damit beim Laden kein Layout-Sprung entsteht. Statt `BrandSpinner` in Listen verwenden.
 */
export function ListSkeleton({ rows = 5, thumb = false, label: labelProp, className }: ListSkeletonProps) {
  const tc = useTranslations('common')
  const label = labelProp ?? tc('laedt')
  return (
    <div className={cn('space-y-3', className)} role="status" aria-label={label} aria-busy="true">
      {Array.from({ length: rows }, (_, i) => (
        <div
          key={i}
          className="bg-card rounded-xl border border-subtle shadow-sm px-4 py-3 flex items-center gap-3"
          aria-hidden
        >
          {thumb ? <Skeleton className="h-12 w-12 shrink-0 rounded-lg" /> : null}
          <div className="flex-1 min-w-0 space-y-2">
            {/* Unterschiedliche Breiten wirken natürlicher als gleich lange Balken */}
            <Skeleton className={cn('h-4', i % 3 === 0 ? 'w-2/3' : i % 3 === 1 ? 'w-1/2' : 'w-3/5')} />
            <Skeleton className={cn('h-3', i % 2 === 0 ? 'w-1/3' : 'w-2/5')} />
          </div>
        </div>
      ))}
      <span className="sr-only">{label}…</span>
    </div>
  )
}

/** Platzhalter für Karten-Raster (Dashboards, Übersichten). */
export function CardGridSkeleton({
  cards = 4,
  label: labelProp,
  className,
}: {
  cards?: number
  label?: string
  className?: string
}) {
  const tc = useTranslations('common')
  const label = labelProp ?? tc('laedt')
  return (
    <div
      className={cn('grid gap-4 sm:grid-cols-2', className)}
      role="status"
      aria-label={label}
      aria-busy="true"
    >
      {Array.from({ length: cards }, (_, i) => (
        <div key={i} className="bg-card rounded-xl border border-subtle shadow-sm p-4 space-y-3" aria-hidden>
          <div className="flex items-center gap-3">
            <Skeleton className="h-10 w-10 rounded-lg" />
            <Skeleton className="h-4 w-1/2" />
          </div>
          <Skeleton className="h-3 w-full" />
          <Skeleton className="h-3 w-4/5" />
        </div>
      ))}
      <span className="sr-only">{label}…</span>
    </div>
  )
}
