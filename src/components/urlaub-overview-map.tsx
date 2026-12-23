'use client'

import dynamic from 'next/dynamic'
import { cn } from '@/lib/utils'
import type { UrlaubOverviewMapProps } from '@/components/urlaub-overview-map.impl'

/** Smartphone: volle Breite; ab `md` feste Höhe – die Landkarte wächst nicht mit dem Fenster */
export const URLAUB_KARTE_HOEHE = 'aspect-[2/1] md:aspect-auto md:h-[240px] md:rounded-xl'

function MapLoadingPlaceholder() {
  return (
    <div className="urlaub-map-root w-full max-md:-mx-4 max-md:w-[calc(100%+2rem)]">
      <div
        className={cn('animate-pulse border border-border bg-muted', URLAUB_KARTE_HOEHE)}
        aria-hidden
      />
    </div>
  )
}

const UrlaubOverviewMapImpl = dynamic(
  () => import('@/components/urlaub-overview-map.impl').then((m) => m.UrlaubOverviewMap),
  { ssr: false, loading: () => <MapLoadingPlaceholder /> }
)

export function UrlaubOverviewMap(props: UrlaubOverviewMapProps) {
  return <UrlaubOverviewMapImpl {...props} />
}

export type { UrlaubOverviewMapProps }
