import { SkeletonBereich } from '@/components/list-skeleton'
import { Skeleton } from '@/components/ui/skeleton'

/** Lade-Platzhalter der Optimierungs-Detailseite: Zurück-Link, Karte mit Angaben und Fotos */
export function OptimierungDetailSkeleton({ label }: { label: string }) {
  return (
    <SkeletonBereich label={label} className="space-y-6">
      <Skeleton className="h-9 w-28" />
      <div className="overflow-hidden rounded-lg border border-subtle bg-card shadow-sm">
        <Skeleton className="h-12 rounded-none" />
        <div className="space-y-6 p-4 md:p-6">
          <div className="space-y-3">
            <Skeleton className="h-4 w-20" />
            <Skeleton className="h-4 w-48" />
            <Skeleton className="h-4 w-40" />
          </div>
          <div className="space-y-3">
            <Skeleton className="h-4 w-16" />
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              <Skeleton className="aspect-[4/3] rounded-xl" />
              <Skeleton className="aspect-[4/3] rounded-xl" />
            </div>
          </div>
        </div>
      </div>
    </SkeletonBereich>
  )
}
