'use client'

import { useState } from 'react'
import Image from 'next/image'
import { PlayCircle, Star } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { PhotoLightbox } from '@/components/photo-lightbox'
import { campingplatzFotoImageSrc } from '@/lib/campingplatz-photo-url'
import type { CampingplatzFoto } from '@/lib/db/types'
import { cn } from '@/lib/utils'
import { CAMPINGPLATZ_KARTE } from './campingplatz-detail-skeleton'

/** Ein großes und höchstens vier kleine Felder; weitere Fotos zeigt die Vollbildansicht */
const MAX_FELDER = 5

/** Raster und Größe der kleinen Felder je nach Anzahl aller Felder */
const RASTER: Record<number, { raster: string; gross: string; klein: (index: number) => string }> = {
  1: { raster: 'grid-cols-1 md:h-[360px]', gross: '', klein: () => '' },
  2: { raster: 'grid-cols-2 md:h-[308px]', gross: 'max-md:aspect-[4/3]', klein: () => '' },
  3: {
    raster: 'grid-cols-2 md:h-[308px] md:grid-cols-3 md:grid-rows-2',
    gross: 'col-span-2 md:row-span-2',
    klein: () => '',
  },
  4: {
    raster: 'grid-cols-3 md:h-[308px] md:grid-cols-4 md:grid-rows-2',
    gross: 'col-span-3 md:col-span-2 md:row-span-2',
    klein: (i) => (i === 0 ? 'md:col-span-2' : ''),
  },
  5: {
    raster: 'grid-cols-4 md:h-[308px] md:grid-rows-2',
    gross: 'col-span-4 md:col-span-2 md:row-span-2',
    klein: () => '',
  },
}

const FELD =
  'relative block w-full min-w-0 overflow-hidden rounded-xl border border-subtle bg-muted text-left outline-none ring-offset-2 transition hover:opacity-95 focus-visible:ring-2 focus-visible:ring-primary md:aspect-auto md:h-full'

function quellenangaben(fotos: CampingplatzFoto[]): string[] {
  const alle = fotos.flatMap((f) => {
    try {
      return f.google_attributions_json ? (JSON.parse(f.google_attributions_json) as string[]) : []
    } catch {
      return []
    }
  })
  return [...new Set(alle.filter(Boolean))]
}

/** Fotos eines Campingplatzes: Standardbild groß, dazu kleine Bilder und das Video. */
export function CampingplatzFotos({ fotos, videoLink }: { fotos: CampingplatzFoto[]; videoLink?: string | null }) {
  const t = useTranslations('campingplaetze.detail')
  const [offenId, setOffenId] = useState<string | null>(null)

  const sortiert = [...fotos].sort((a, b) => Number(Boolean(b.is_cover)) - Number(Boolean(a.is_cover)))
  const sichtbar = sortiert.slice(0, MAX_FELDER - (videoLink ? 1 : 0))
  const weitere = sortiert.length - sichtbar.length
  const felder = sichtbar.length + (videoLink ? 1 : 0)
  const layout = RASTER[felder]
  const quellen = quellenangaben(fotos)

  if (!layout) {
    return (
      <section aria-label={t('photos')} className={cn(CAMPINGPLATZ_KARTE, 'p-4 text-sm text-muted-foreground md:p-5')}>
        {t('noPhotos')}
      </section>
    )
  }

  const groesse = (index: number) =>
    index === 0 ? cn('aspect-[16/9]', layout.gross) : cn('aspect-[4/3]', layout.klein(index - 1))

  return (
    <section aria-label={t('photos')} className="min-w-0 space-y-2">
      <div className={cn('grid gap-2', layout.raster)}>
        {sichtbar.map((f, i) => {
          const mehr = i === sichtbar.length - 1 ? weitere : 0
          return (
            <button
              key={f.id}
              type="button"
              aria-label={mehr > 0 ? t('photoOpenMore', { count: mehr }) : t('photoOpen')}
              className={cn(FELD, groesse(i))}
              onClick={() => setOffenId(f.id)}
            >
              <Image
                src={campingplatzFotoImageSrc(f.id, 800)}
                alt=""
                width={800}
                height={600}
                unoptimized
                className="absolute inset-0 h-full w-full object-cover"
              />
              {f.is_cover ? (
                <span
                  className="pointer-events-none absolute left-2 top-2 inline-flex h-5 w-5 items-center justify-center rounded bg-primary text-white shadow-sm"
                  title={t('coverPhoto')}
                >
                  <Star className="h-3.5 w-3.5 shrink-0 fill-white stroke-white" strokeWidth={1.25} aria-hidden />
                </span>
              ) : null}
              {mehr > 0 ? (
                <span
                  className="absolute inset-0 flex items-center justify-center bg-black/55 text-lg font-semibold text-white"
                  aria-hidden
                >
                  +{mehr}
                </span>
              ) : null}
            </button>
          )
        })}
        {videoLink ? (
          <a
            href={videoLink}
            target="_blank"
            rel="noopener noreferrer"
            className={cn(FELD, groesse(felder - 1))}
          >
            <span className="absolute inset-0 flex flex-col items-center justify-center gap-1 text-brand-heading">
              <PlayCircle className="h-8 w-8 shrink-0" strokeWidth={1.5} aria-hidden />
              <span className="text-xs font-medium">{t('video')}</span>
            </span>
          </a>
        ) : null}
      </div>
      {quellen.length > 0 ? (
        <p className="text-[11px] leading-snug text-muted-foreground">{quellen.join(' · ')}</p>
      ) : null}
      <PhotoLightbox
        fotos={sortiert}
        openId={offenId}
        onOpenIdChange={setOffenId}
        imageSrc={(fotoId) => campingplatzFotoImageSrc(fotoId, 2400)}
      />
    </section>
  )
}
