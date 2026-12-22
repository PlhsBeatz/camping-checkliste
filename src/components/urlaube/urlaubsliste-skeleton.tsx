import { Skeleton } from '@/components/ui/skeleton'
import { SkeletonBereich } from '@/components/list-skeleton'
import { cn } from '@/lib/utils'

const KARTE = 'rounded-xl border border-subtle bg-card shadow-sm'

/**
 * Lade-Platzhalter der Urlaubsliste: große Karte, Kacheln, Jahresstreifen – mit denselben
 * Umbrüchen (`sm`/`md`/`xl`) und Höhen wie der echte Inhalt, damit beim Laden nichts springt.
 */
export function UrlaubslisteSkeleton({ label }: { label: string }) {
  return (
    <SkeletonBereich label={label} className="space-y-6">
      {/* NaechsterUrlaubCard */}
      <div className={cn(KARTE, 'overflow-hidden md:flex')}>
        <Skeleton className="h-44 rounded-none md:h-auto md:min-h-[15rem] md:w-[47%] md:shrink-0" />
        <div className="min-w-0 flex-1 space-y-4 p-4 md:p-6">
          <div className="flex items-start gap-4">
            <div className="flex-1 space-y-2">
              <Skeleton className="h-3.5 w-24" />
              <Skeleton className="h-7 w-4/5 md:h-8" />
              <Skeleton className="h-4 w-3/5" />
              <Skeleton className="h-3.5 w-2/5" />
            </div>
            <Skeleton className="h-12 w-11 shrink-0" />
          </div>
          <Skeleton className="h-[59px] rounded-lg" />
          <Skeleton className="h-8" />
          <div className="flex gap-2">
            <Skeleton className="h-11 flex-1" />
            <Skeleton className="h-11 flex-1" />
          </div>
        </div>
      </div>

      {/* UrlaubTile */}
      <div className="space-y-3">
        <Skeleton className="h-5 w-20" />
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3 xl:gap-4">
          {['', '', 'hidden xl:flex'].map((klasse, i) => (
            <div key={i} className={cn(KARTE, 'flex items-center gap-3 px-3 py-3', klasse)}>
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
      <div className="space-y-3">
        <Skeleton className="h-5 w-40" />
        <div className={cn(KARTE, 'divide-y divide-border')}>
          <div className="h-9" />
          {[0, 1, 2].map((i) => (
            <div key={i} className="grid gap-x-4 gap-y-2.5 px-4 py-3.5 md:grid-cols-[12.5rem_minmax(0,1fr)] md:items-center md:pl-6 md:pr-[50px]">
              <Skeleton className="h-6 w-36 md:h-[43px]" />
              <Skeleton className="h-3.5" />
            </div>
          ))}
        </div>
      </div>
    </SkeletonBereich>
  )
}
