'use client'

import dynamic from 'next/dynamic'
import type { CampingplatzOverviewMapProps } from '@/components/campingplatz-overview-map.impl'
import { cn } from '@/lib/utils'

const CampingplatzOverviewMapImpl = dynamic(
  () =>
    import('@/components/campingplatz-overview-map.impl').then((m) => m.CampingplatzOverviewMap),
  { ssr: false, loading: () => <div className="h-full w-full animate-pulse bg-muted" aria-hidden /> }
)

export function CampingplatzOverviewMap({ className, ...props }: CampingplatzOverviewMapProps) {
  return (
    // Höhe schon hier, damit beim Nachladen der Karte nichts springt
    <div className={cn('w-full', className)}>
      <CampingplatzOverviewMapImpl {...props} className="h-full" />
    </div>
  )
}

export type { CampingplatzOverviewMapProps }
