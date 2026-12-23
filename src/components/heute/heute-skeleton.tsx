import { SkeletonBereich } from '@/components/list-skeleton'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'

/** Urlaub und Packliste gleich groß nebeneinander, am Smartphone untereinander */
export const HEUTE_KACHELN = 'grid grid-cols-1 gap-3 md:grid-cols-2 md:gap-6'
export const HEUTE_KACHEL =
  'relative flex min-w-0 flex-col overflow-hidden rounded-xl border border-subtle bg-card shadow-sm transition-colors has-[[data-kartenlink]:hover]:bg-muted'
/** Am Smartphone schmal links neben dem Text, damit die Aufgaben ohne Scrollen beginnen */
export const HEUTE_KACHEL_FOTO = 'max-md:w-24 md:h-[180px] xl:h-[210px]'
export const HEUTE_KACHEL_INHALT = 'flex min-w-0 flex-1 flex-col gap-2 p-3 md:gap-4 md:p-5'
/** Smartphone: Ring links über beide Textzeilen, Buttons darunter; ab `md` untereinander */
export const HEUTE_PACK_INHALT =
  'flex-1 p-3 max-md:grid max-md:grid-cols-[auto_minmax(0,1fr)] max-md:gap-x-4 max-md:gap-y-1 md:flex md:flex-col md:gap-4 md:p-5'
export const HEUTE_PACK_RING =
  'h-20 w-20 max-md:row-span-2 max-md:row-start-1 max-md:self-center md:h-[120px] md:w-[120px] xl:h-[196px] xl:w-[196px]'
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
        <div className={cn(KARTE, 'overflow-hidden max-md:flex')}>
          <Skeleton className={cn('shrink-0 rounded-none max-md:h-auto', HEUTE_KACHEL_FOTO)} />
          <div className={HEUTE_KACHEL_INHALT}>
            <Skeleton className="h-12 w-2/3" />
            <Skeleton className="h-12 w-1/2" />
            <Skeleton className="h-10 w-44 max-md:hidden" />
          </div>
        </div>
        <div className={cn(KARTE, HEUTE_PACK_INHALT)}>
          <Skeleton className="h-12 w-1/2 max-md:col-start-2 max-md:w-full" />
          <div className="flex flex-1 items-center gap-5 max-md:contents xl:gap-9">
            <Skeleton className={cn('rounded-full', HEUTE_PACK_RING)} />
            <Skeleton className="h-10 w-32 max-md:col-start-2" />
          </div>
          <Skeleton className="h-10 w-44 max-md:col-span-2 max-md:mt-2 max-md:h-11 max-md:w-full" />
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
