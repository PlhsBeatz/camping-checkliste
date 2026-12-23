import { SkeletonBereich } from '@/components/list-skeleton'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'

/** Urlaub und Packliste gleich groß nebeneinander, am Smartphone untereinander */
export const HEUTE_KACHELN = 'grid grid-cols-1 gap-4 md:grid-cols-2 md:gap-6'
export const HEUTE_KACHEL =
  'relative flex min-w-0 flex-col overflow-hidden rounded-xl border border-subtle bg-card shadow-sm transition-colors has-[[data-kartenlink]:hover]:bg-muted'
export const HEUTE_KACHEL_FOTO = 'h-[150px] md:h-[180px] xl:h-[210px]'
/** Titel-Link füllt die Kachel; Buttons liegen mit `z-[2]` darüber */
export const HEUTE_KACHEL_TITELLINK =
  'after:absolute after:inset-0 after:z-[1] after:rounded-xl hover:underline focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-ring'
/** Aufgaben, daneben Fahrt und Direktlinks – auch für den echten Inhalt */
export const HEUTE_RASTER = 'grid grid-cols-1 items-start gap-6 xl:grid-cols-[minmax(0,1fr)_320px]'

const KARTE = 'rounded-xl border border-subtle bg-card shadow-sm'

/** Lade-Platzhalter mit denselben Umbrüchen wie die Seite „Heute“ */
export function HeuteSkeleton({ label }: { label: string }) {
  return (
    <SkeletonBereich label={label} className="space-y-6">
      <div className={HEUTE_KACHELN}>
        <div className={cn(KARTE, 'overflow-hidden')}>
          <Skeleton className={cn('rounded-none', HEUTE_KACHEL_FOTO)} />
          <div className="space-y-4 p-4 md:p-5">
            <Skeleton className="h-12 w-2/3" />
            <Skeleton className="h-12 w-1/2" />
            <Skeleton className="h-10 w-44" />
          </div>
        </div>
        <div className={cn(KARTE, 'flex flex-col gap-4 p-4 md:p-5')}>
          <Skeleton className="h-12 w-1/2" />
          <div className="flex flex-1 items-center gap-5 xl:gap-9">
            <Skeleton className="h-[120px] w-[120px] rounded-full xl:h-[196px] xl:w-[196px]" />
            <Skeleton className="h-10 w-32" />
          </div>
          <Skeleton className="h-10 w-44" />
        </div>
      </div>
      <div className={HEUTE_RASTER}>
        <div className="space-y-3">
          <Skeleton className="h-6 w-32" />
          {[0, 1, 2].map((i) => (
            <div key={i} className={cn(KARTE, 'flex items-center gap-3 p-3')}>
              <Skeleton className="h-8 w-8 shrink-0 rounded-lg" />
              <div className="flex-1 space-y-2">
                <Skeleton className="h-4 w-1/2" />
                <Skeleton className="h-3 w-1/3" />
              </div>
            </div>
          ))}
        </div>
      </div>
    </SkeletonBereich>
  )
}
