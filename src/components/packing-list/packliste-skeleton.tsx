import { SkeletonBereich } from '@/components/list-skeleton'
import { RAHMEN_BREITE } from '@/components/page-shell'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'

const KARTE = 'rounded-xl border border-subtle bg-card shadow-sm'
const ZEILEN = ['w-1/2', 'w-2/3', 'w-2/5', 'w-3/5', 'w-1/2', 'w-1/3']

/** Lade-Platzhalter unter dem Seitenkopf: Fortschritt und Reiter, Einträge, ab `xl` das Packprofil */
export function PacklisteSkeleton({ label }: { label: string }) {
  return (
    <SkeletonBereich label={label}>
      <div className="bg-card px-4 shadow lg:px-8">
        <div className={cn('flex items-center gap-2 px-1 lg:px-0', RAHMEN_BREITE)}>
          <Skeleton className="h-2.5 flex-1 rounded-full" />
          <Skeleton className="h-4 w-8" />
        </div>
        <div className="flex gap-10 overflow-hidden px-2 pb-5 pt-4 lg:px-0">
          {['w-20', 'w-24', 'w-16', 'w-28'].map((breite) => (
            <Skeleton key={breite} className={cn('h-3 shrink-0', breite)} />
          ))}
        </div>
      </div>
      <div className="px-4 sm:px-6 lg:px-8">
        <div className={cn('xl:grid xl:grid-cols-[minmax(0,1fr)_320px] xl:gap-6', RAHMEN_BREITE)}>
          <div className="min-w-0 pt-6">
            <Skeleton className="mb-3 h-3 w-32" />
            {ZEILEN.map((breite, i) => (
              <div key={i} className={cn(KARTE, 'mb-3 flex items-center gap-3 p-4')}>
                <Skeleton className="h-6 w-6 shrink-0" />
                <Skeleton className={cn('h-4', breite)} />
              </div>
            ))}
          </div>
          <div className="hidden space-y-4 py-6 xl:block">
            <div className={cn(KARTE, 'space-y-3.5 p-3.5')}>
              <Skeleton className="h-5 w-28" />
              <Skeleton className="h-16 w-full rounded-lg" />
              {[0, 1, 2].map((i) => (
                <div key={i} className="flex items-center gap-3">
                  <Skeleton className="h-9 w-9 shrink-0 rounded-full" />
                  <Skeleton className="h-4 w-1/2" />
                </div>
              ))}
            </div>
            <div className={cn(KARTE, 'space-y-3.5 p-3.5')}>
              <Skeleton className="h-5 w-20" />
              <Skeleton className="h-10 w-full" />
            </div>
          </div>
        </div>
      </div>
    </SkeletonBereich>
  )
}
