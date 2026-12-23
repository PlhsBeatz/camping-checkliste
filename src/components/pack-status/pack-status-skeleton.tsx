import { SkeletonBereich } from '@/components/list-skeleton'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'

/** Hauptspalte und Randspalte (Packfortschritt) – auch für den echten Inhalt */
export const PACK_STATUS_RASTER =
  'grid grid-cols-1 items-start gap-6 xl:grid-cols-[minmax(0,1fr)_320px] xl:grid-rows-[auto_1fr]'
/** Fahrzeuge nebeneinander, sobald zwei Karten mit Legende Platz haben */
export const FAHRZEUG_RASTER = 'grid grid-cols-1 gap-3 md:grid-cols-2'

const KARTE = 'rounded-xl border border-subtle bg-card p-4 shadow-sm'

/** Lade-Platzhalter mit denselben Umbrüchen wie der Pack-Status */
export function PackStatusSkeleton({ label }: { label: string }) {
  return (
    <SkeletonBereich label={label} className={PACK_STATUS_RASTER}>
      <div className="min-w-0 space-y-3">
        <Skeleton className="h-6 w-52" />
        <div className={FAHRZEUG_RASTER}>
          {[0, 1].map((i) => (
            <div key={i} className={cn(KARTE, 'space-y-3.5')}>
              <div className="flex justify-between">
                <Skeleton className="h-10 w-32" />
                <Skeleton className="h-10 w-16" />
              </div>
              <Skeleton className="h-3.5 rounded-full" />
              <Skeleton className="h-5 w-4/5" />
            </div>
          ))}
        </div>
      </div>
      <div className={cn(KARTE, 'space-y-4 xl:col-start-2 xl:row-span-2 xl:row-start-1')}>
        <Skeleton className="h-6 w-36" />
        {[0, 1, 2, 3, 4].map((i) => (
          <div key={i} className="space-y-1.5">
            <Skeleton className="h-5 w-1/2" />
            <Skeleton className="h-1.5" />
          </div>
        ))}
      </div>
      <div className="min-w-0 space-y-3">
        <Skeleton className="h-6 w-44" />
        <div className={cn(KARTE, 'grid gap-2 md:grid-cols-2 xl:grid-cols-3')}>
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-11" />
          ))}
        </div>
      </div>
    </SkeletonBereich>
  )
}
