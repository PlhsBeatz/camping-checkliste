import { SkeletonBereich } from '@/components/list-skeleton'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'

/** Hauptspalte und Randspalte (Lage und Anfahrt) – auch für den echten Inhalt */
export const CAMPINGPLATZ_RASTER =
  'grid grid-cols-1 items-start gap-6 xl:grid-cols-[minmax(0,1fr)_320px] xl:grid-rows-[auto_1fr]'
/** Randspalte: am Smartphone zwischen Fotos und Vor-/Nachteilen, am PC rechts */
export const CAMPINGPLATZ_RANDSPALTE = 'min-w-0 space-y-4 xl:col-start-2 xl:row-span-2 xl:row-start-1'
export const CAMPINGPLATZ_KARTE = 'rounded-xl border border-subtle bg-card shadow-sm'
/** Karte über den Angaben; auf mittleren Breiten daneben, damit sie kompakt bleibt */
export const LAGE_RASTER = 'overflow-hidden md:max-xl:grid md:max-xl:grid-cols-2'
/** Feste Höhe – die Landkarte wächst nicht mit dem Fenster */
export const LANDKARTE_HOEHE = 'h-[220px] md:max-xl:h-full md:max-xl:min-h-[220px]'

/** Lade-Platzhalter mit denselben Umbrüchen wie die Detailseite */
export function CampingplatzDetailSkeleton({ label }: { label: string }) {
  return (
    <SkeletonBereich label={label} className={CAMPINGPLATZ_RASTER}>
      <div className="grid min-w-0 grid-cols-4 gap-2 md:h-[308px] md:grid-rows-2">
        <Skeleton className="col-span-4 aspect-[16/9] rounded-xl md:col-span-2 md:row-span-2 md:aspect-auto" />
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="aspect-[4/3] rounded-xl md:aspect-auto" />
        ))}
      </div>
      <div className={CAMPINGPLATZ_RANDSPALTE}>
        <div className={cn(CAMPINGPLATZ_KARTE, LAGE_RASTER)}>
          <Skeleton className={cn('rounded-none', LANDKARTE_HOEHE)} />
          <div className="space-y-4 p-4">
            <Skeleton className="h-5 w-3/4" />
            <Skeleton className="h-5 w-1/2" />
            <Skeleton className="h-9 w-48" />
          </div>
        </div>
      </div>
      <div className="min-w-0 space-y-6">
        {[0, 1].map((i) => (
          <div key={i} className={cn(CAMPINGPLATZ_KARTE, 'space-y-3 p-4 md:p-5')}>
            <Skeleton className="h-6 w-28" />
            <Skeleton className="h-4 w-2/3" />
            <Skeleton className="h-4 w-1/2" />
          </div>
        ))}
      </div>
    </SkeletonBereich>
  )
}
