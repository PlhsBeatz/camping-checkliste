import { SkeletonBereich } from '@/components/list-skeleton'
import { Skeleton } from '@/components/ui/skeleton'

/** Aufbau der Wartungsseite: Filter, zwei Karten, Liste, am PC die Randspalte */
export function WartungSkeleton({ label }: { label: string }) {
  return (
    <SkeletonBereich label={label} className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
      <div className="space-y-6">
        <div className="flex gap-2">
          {['w-16', 'w-28', 'w-20'].map((w) => (
            <Skeleton key={w} className={`h-11 rounded-full ${w}`} />
          ))}
        </div>
        <div className="space-y-3">
          <Skeleton className="h-5 w-32" />
          {[0, 1].map((i) => (
            <div key={i} className="space-y-3 rounded-xl border border-subtle bg-card p-4 shadow-sm">
              <Skeleton className="h-5 w-1/2" />
              <Skeleton className="h-4 w-2/3" />
              <Skeleton className="h-11 w-full lg:w-64" />
            </div>
          ))}
        </div>
        <div className="space-y-3">
          <Skeleton className="h-5 w-32" />
          <div className="divide-y divide-border rounded-xl border border-subtle bg-card shadow-sm">
            {[0, 1, 2].map((i) => (
              <div key={i} className="flex h-16 items-center justify-between px-4">
                <Skeleton className="h-4 w-2/5" />
                <Skeleton className="h-4 w-20" />
              </div>
            ))}
          </div>
        </div>
      </div>
      <div className="hidden space-y-3 xl:block">
        <Skeleton className="h-5 w-56" />
        <Skeleton className="h-64 w-full rounded-xl" />
      </div>
    </SkeletonBereich>
  )
}
