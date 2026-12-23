import { SkeletonBereich } from '@/components/list-skeleton'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'

/** Reiseplan links, Karte und Auswahl rechts – auch für den echten Inhalt (ab `lg`) */
export const URLAUB_DETAIL_RASTER =
  'grid grid-cols-1 items-start gap-6 lg:grid-cols-2 xl:grid-cols-[minmax(0,26rem)_minmax(0,1fr)] 2xl:grid-cols-[minmax(0,28rem)_minmax(0,1fr)]'

const KARTE = 'rounded-xl border border-subtle bg-card shadow-sm'

/** Lade-Platzhalter mit denselben Umbrüchen wie die Detailseite */
export function UrlaubDetailSkeleton({ label }: { label: string }) {
  return (
    <SkeletonBereich label={label} className={URLAUB_DETAIL_RASTER}>
      <div className="min-w-0 space-y-4">
        <div className={KARTE}>
          <div className="flex items-center gap-3 px-4 py-3">
            <Skeleton className="h-11 w-11 shrink-0 rounded-lg" />
            <div className="flex-1 space-y-2">
              <Skeleton className="h-5 w-2/5" />
              <Skeleton className="h-3 w-3/5" />
            </div>
          </div>
          <div className="flex h-10 items-center justify-center border-t border-subtle">
            <Skeleton className="h-4 w-24" />
          </div>
        </div>
        <Skeleton className="h-5 w-20" />
        {[0, 1, 2].map((i) => (
          <div key={i} className="grid grid-cols-[1.75rem_1.25rem_minmax(0,1fr)] gap-x-1.5">
            <Skeleton className="h-8 w-full" />
            <Skeleton className="mx-auto mt-2 h-3.5 w-3.5 rounded-full" />
            <div className={cn(KARTE, 'flex gap-3 px-3 py-2.5')}>
              <Skeleton className="h-12 w-12 shrink-0 rounded-lg" />
              <div className="flex-1 space-y-2">
                <Skeleton className="h-4 w-2/3" />
                <Skeleton className="h-3 w-1/2" />
                <Skeleton className="h-5 w-20 rounded-full" />
              </div>
            </div>
          </div>
        ))}
      </div>
      <div className="hidden min-w-0 space-y-4 lg:block">
        <Skeleton className="h-[240px] rounded-xl" />
        <div className={cn(KARTE, 'space-y-4 p-5')}>
          <Skeleton className="h-6 w-1/2" />
          <Skeleton className="h-14 w-2/3" />
          <Skeleton className="h-9 w-full" />
          <Skeleton className="h-28 w-full" />
        </div>
      </div>
    </SkeletonBereich>
  )
}
