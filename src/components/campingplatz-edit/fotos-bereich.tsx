'use client'

import { useEffect, useRef, useState } from 'react'
import Image from 'next/image'
import { Camera, Check, ImageOff, Images, MapPin, Plus, Undo2, X } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { toast } from 'sonner'
import type { PlacePhotoForPicker } from '@/components/campingplatz-address-autocomplete'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'
import { apiFehlertext } from '@/lib/api-fehlertext'
import type { ApiResponse } from '@/lib/api-types'
import { placesPhotoProxyUrl } from '@/lib/places-photo'
import { cn } from '@/lib/utils'
import { Abschnitt } from './abschnitt'
import type { PlatzFotos } from './use-platz-fotos'

const FOKUS = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring'
const RASTER = 'grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-3'
const KACHEL = 'relative aspect-square overflow-hidden rounded-lg border border-subtle bg-muted'

/**
 * Fotos des Platzes mit einem gestrichelten Feld am Ende: Von dort kommen Kamera, Bilder und Google.
 * Google-Fotos stehen darunter zum Antippen und wandern dann nach oben.
 */
export function FotosBereich({
  bilder,
  googlePlaceId,
  videoLink,
  onVideoLinkChange,
  gesperrt,
}: {
  bilder: PlatzFotos
  /** Eintrag, zu dem sich Fotos bei Google nachladen lassen; leer = kein Angebot */
  googlePlaceId: string
  videoLink: string
  onVideoLinkChange: (wert: string) => void
  gesperrt: boolean
}) {
  const t = useTranslations('campingplaetze.edit')
  const tc = useTranslations('common')
  const kameraRef = useRef<HTMLInputElement>(null)
  const dateiRef = useRef<HTMLInputElement>(null)
  const [googleLaedt, setGoogleLaedt] = useState(false)
  /** Google-Bilder, die nicht laden (z. B. Schlüssel abgelehnt) – nicht zum Übernehmen anbieten (#472) */
  const [defekt, setDefekt] = useState<ReadonlySet<string>>(new Set())

  useEffect(() => setDefekt(new Set()), [bilder.google])

  const dateienGewaehlt = (e: React.ChangeEvent<HTMLInputElement>) => {
    const dateien = [...(e.target.files ?? [])]
    e.target.value = ''
    if (dateien.length > 0) void bilder.dateienDazu(dateien)
  }

  const ladeGoogle = async () => {
    setGoogleLaedt(true)
    try {
      const res = await fetch(`/api/google-place-photos?placeId=${encodeURIComponent(googlePlaceId)}`)
      const data = (await res.json()) as ApiResponse<{ photos?: PlacePhotoForPicker[] }>
      if (!data.success) {
        toast.error(t('googleLadenFehler'), { description: apiFehlertext(data) })
        return
      }
      const liste = data.data?.photos ?? []
      if (liste.length === 0) toast.info(t('googleKeineFotos'))
      bilder.setGoogle(liste)
    } catch {
      toast.error(t('googleLadenFehler'), { description: tc('networkError') })
    } finally {
      setGoogleLaedt(false)
    }
  }

  return (
    <div className="space-y-6">
      <div className="space-y-3">
        <input
          ref={dateiRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          multiple
          className="hidden"
          data-foto-auswahl
          onChange={dateienGewaehlt}
        />
        <input
          ref={kameraRef}
          type="file"
          accept="image/*"
          capture="environment"
          className="hidden"
          onChange={dateienGewaehlt}
        />
        <div className={RASTER}>
          {bilder.laedt && [0, 1].map((i) => <Skeleton key={i} className="aspect-square rounded-lg" />)}
          {bilder.fotos.map((f, i) => {
            const titelbild = f.key === bilder.titelbild
            return (
              <div key={f.key} className={KACHEL} role="group" aria-label={t('fotoNr', { nr: i + 1 })}>
                <Image src={f.src} alt="" fill unoptimized className="object-cover" />
                <button
                  type="button"
                  onClick={() => bilder.entferne(f.key)}
                  disabled={gesperrt}
                  aria-label={t('fotoEntfernen', { nr: i + 1 })}
                  className={cn('group/x absolute right-0 top-0 flex h-11 w-11 items-center justify-center rounded-md', FOKUS)}
                >
                  <span className="flex h-7 w-7 items-center justify-center rounded-full bg-black/65 text-white transition-colors group-hover/x:bg-destructive">
                    <X className="h-4 w-4" aria-hidden />
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => bilder.setTitelbild(f.key)}
                  disabled={gesperrt}
                  aria-pressed={titelbild}
                  className={cn(
                    'absolute inset-x-0 bottom-0 flex min-h-10 items-center justify-center gap-1.5 px-2 text-[13px] font-medium text-white transition-colors',
                    titelbild ? 'bg-primary' : 'bg-black/65 hover:bg-black/80',
                    FOKUS
                  )}
                >
                  {titelbild && <Check className="h-4 w-4 shrink-0" aria-hidden />}
                  {titelbild ? t('titelbild') : t('alsTitelbild')}
                </button>
              </div>
            )
          })}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                disabled={gesperrt}
                className={cn(
                  'flex aspect-square flex-col items-center justify-center gap-1.5 rounded-lg border-2 border-dashed border-input bg-muted/30 px-2 text-muted-foreground transition-colors',
                  'hover:bg-muted hover:text-foreground disabled:pointer-events-none disabled:opacity-50',
                  FOKUS
                )}
              >
                <Plus className="h-7 w-7" aria-hidden />
                <span className="text-center text-sm font-medium leading-tight">{t('fotoHinzufuegen')}</span>
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              <DropdownMenuItem className="min-h-11 gap-2.5" onSelect={() => kameraRef.current?.click()}>
                <Camera className="h-4 w-4" aria-hidden />
                {t('fotoAufnehmen')}
              </DropdownMenuItem>
              <DropdownMenuItem className="min-h-11 gap-2.5" onSelect={() => dateiRef.current?.click()}>
                <Images className="h-4 w-4" aria-hidden />
                {t('bilderAuswaehlen')}
              </DropdownMenuItem>
              {googlePlaceId && bilder.google.length === 0 && (
                <DropdownMenuItem className="min-h-11 gap-2.5" onSelect={() => void ladeGoogle()}>
                  <MapPin className="h-4 w-4" aria-hidden />
                  {t('ausGoogleMaps')}
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        <div role="status">
          {bilder.entfernt && (
            <p className="flex flex-wrap items-center justify-between gap-x-3 rounded-lg bg-muted py-1 pl-3.5 pr-1 text-sm">
              {t('fotoEntfernt')}
              <Button type="button" variant="ghost" className="h-11" onClick={bilder.holeZurueck}>
                <Undo2 className="mr-1.5 h-4 w-4" aria-hidden />
                {tc('undo')}
              </Button>
            </p>
          )}
        </div>
      </div>

      {(googleLaedt || bilder.google.length > 0) && (
        <Abschnitt titel={t('googleFotos')}>
          <p className="text-sm text-muted-foreground">{t('googleAntippen')}</p>
          {defekt.size > 0 && (
            <p className="text-sm text-destructive" role="status">
              {t('googleFehler')}
            </p>
          )}
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
            {googleLaedt && [0, 1, 2, 3, 4].map((i) => <Skeleton key={i} className="aspect-square rounded-lg" />)}
            {bilder.google.map((foto, i) => {
              const kaputt = defekt.has(foto.name)
              const an = bilder.istUebernommen(foto.name)
              return (
                <button
                  key={foto.name}
                  type="button"
                  disabled={gesperrt || kaputt}
                  aria-pressed={an}
                  aria-label={t('googleFotoNr', { nr: i + 1 })}
                  onClick={() => bilder.schalteGoogle(foto)}
                  className={cn(KACHEL, FOKUS, an && 'ring-2 ring-primary ring-offset-1 ring-offset-background')}
                >
                  {kaputt ? (
                    <span className="flex h-full items-center justify-center text-muted-foreground">
                      <ImageOff className="h-5 w-5" aria-hidden />
                    </span>
                  ) : (
                    <>
                      <Image
                        src={placesPhotoProxyUrl(foto.name, 400)}
                        alt=""
                        fill
                        unoptimized
                        onError={() => setDefekt((prev) => new Set(prev).add(foto.name))}
                        className={cn('object-cover', an && 'opacity-60')}
                      />
                      <span
                        aria-hidden
                        className={cn(
                          'absolute right-1.5 top-1.5 flex h-6 w-6 items-center justify-center rounded-full text-white',
                          an ? 'bg-primary' : 'bg-black/65'
                        )}
                      >
                        {an ? <Check className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
                      </span>
                    </>
                  )}
                </button>
              )
            })}
          </div>
        </Abschnitt>
      )}
      {bilder.quellen.length > 0 && (
        <p className="text-[13px] leading-snug text-muted-foreground">
          {t('fotoQuellen', { namen: bilder.quellen.join(', ') })}
        </p>
      )}

      <Abschnitt titel={t('video')}>
        <div className="space-y-1.5">
          <Label htmlFor="cp-video">{t('videoLink')}</Label>
          <Input
            id="cp-video"
            type="url"
            inputMode="url"
            value={videoLink}
            onChange={(e) => onVideoLinkChange(e.target.value)}
            placeholder="https://youtube.com/…"
          />
        </div>
      </Abschnitt>
    </div>
  )
}
