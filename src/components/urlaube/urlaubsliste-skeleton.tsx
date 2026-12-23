import { Skeleton } from '@/components/ui/skeleton'
import { SkeletonBereich } from '@/components/list-skeleton'
import { cn } from '@/lib/utils'

/** Hauptspalte und Randspalte („Danach“) am PC – auch für den echten Inhalt */
export const URLAUBE_RASTER = 'xl:grid-cols-[minmax(0,1fr)_320px] xl:grid-rows-[auto_1fr]'

const KARTE = 'rounded-xl border border-subtle bg-card shadow-sm'

/**
 * Lade-Platzhalter der Urlaubsliste: große Karte, „Danach“, Jahresstreifen – mit denselben
 * Umbrüchen (`md`/`xl`) und Höhen wie der echte Inhalt, damit beim Laden nichts springt.
 */
export function UrlaubslisteSkeleton({ label }: { label: string }) {
  return (
    <SkeletonBereich label={label} className={cn('grid grid-cols-1 items-start gap-6', URLAUBE_RASTER)}>
      {/* NaechsterUrlaubCard */}
      <div className={cn(KARTE, 'overflow-hidden md:flex')}>
        <Skeleton className="h-40 rounded-none md:h-auto md:min-h-[13rem] md:w-[31%] md:max-w-[18rem] md:shrink-0" />
        <div className="min-w-0 flex-1 space-y-3.5 p-4 md:px-5">
          <div className="flex items-start gap-4">
            <div className="flex-1 space-y-2">
              <Skeleton className="h-3.5 w-24" />
              <Skeleton className="h-7 w-4/5" />
              <Skeleton className="h-4 w-3/5" />
              <Skeleton className="h-3.5 w-2/5 md:hidden" />
            </div>
            <Skeleton className="h-12 w-11 shrink-0" />
          </div>
          <div className="flex flex-wrap items-center gap-x-8 gap-y-3">
            <Skeleton className="h-[39px] flex-1 basis-64 rounded-lg" />
            <Skeleton className="h-8 flex-1 basis-52" />
          </div>
          <div className="flex gap-2">
            <Skeleton className="h-11 flex-1 md:h-9 md:w-32 md:flex-none" />
            <Skeleton className="h-11 flex-1 md:h-9 md:w-32 md:flex-none" />
          </div>
        </div>
      </div>

      {/* „Danach“ mit UrlaubZeile */}
      <div className={cn(KARTE, 'px-4 pb-1 pt-3.5 xl:col-start-2 xl:row-span-2 xl:row-start-1')}>
        <Skeleton className="mb-3.5 h-5 w-20" />
        <div className="divide-y divide-border border-t border-border">
          {[0, 1].map((i) => (
            <div key={i} className="flex items-center gap-3 py-3">
              <Skeleton className="h-14 w-14 shrink-0 rounded-lg" />
              <div className="flex h-16 flex-1 flex-col justify-between py-0.5">
                <Skeleton className="h-4 w-3/4" />
                <Skeleton className="h-3.5 w-3/5" />
                <Skeleton className="h-3.5 w-1/3" />
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* JahresStreifen */}
      <div className="min-w-0 space-y-3">
        <Skeleton className="h-5 w-40" />
        <div className={cn(KARTE, 'divide-y divide-border')}>
          <div className="h-9" />
          {[0, 1, 2].map((i) => (
            <div key={i} className="grid gap-x-4 gap-y-2.5 px-4 py-3.5 md:grid-cols-[10rem_minmax(0,1fr)] md:items-center md:pl-6 md:pr-[50px]">
              <Skeleton className="h-6 w-36 md:h-[43px]" />
              <Skeleton className="h-3.5" />
            </div>
          ))}
        </div>
      </div>
    </SkeletonBereich>
  )
}
