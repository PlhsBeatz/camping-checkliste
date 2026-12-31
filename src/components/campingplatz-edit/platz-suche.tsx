'use client'

import { useState } from 'react'
import { CircleAlert, Link2, Pencil, RefreshCw, WifiOff } from 'lucide-react'
import { useTranslations } from 'next-intl'
import {
  CampingplatzAddressAutocomplete,
  type CampingplatzAddressResolve,
  type OrtssucheStatus,
  type PlacePhotoForPicker,
} from '@/components/campingplatz-address-autocomplete'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { ladeOrtAusLink } from '@/lib/google-ort-aus-link'

type Gefunden = (ort: CampingplatzAddressResolve, fotos: PlacePhotoForPicker[]) => void

/** Suche in Google Maps mit Rückfall: Link einfügen, von Hand eintragen oder (beim Bearbeiten) abbrechen. */
export function PlatzSuche({
  suche,
  onSucheChange,
  onGefunden,
  onFotos,
  onStatus,
  onVonHand,
  onAbbrechen,
  fehler,
}: {
  suche: string
  onSucheChange: (suche: string) => void
  onGefunden: (ort: CampingplatzAddressResolve) => void
  onFotos: (fotos: PlacePhotoForPicker[]) => void
  onStatus: (status: OrtssucheStatus) => void
  onVonHand?: () => void
  onAbbrechen?: () => void
  fehler: string | null
}) {
  const t = useTranslations('campingplaetze.edit')
  const tc = useTranslations('common')
  return (
    <div className="space-y-5">
      <div className="space-y-1.5">
        <Label htmlFor="cp-suche">{t('suche')}</Label>
        <CampingplatzAddressAutocomplete
          eingebettet
          id="cp-suche"
          fehlerId={fehler ? 'cp-suche-fehler' : undefined}
          value={suche}
          onChange={onSucheChange}
          onResolve={onGefunden}
          onPlacePhotos={onFotos}
          onStatus={onStatus}
          placeholder={t('suchePlatzhalter')}
        />
        <FeldFehler id="cp-suche-fehler" text={fehler} />
      </div>
      <div className="border-t border-subtle pt-4">
        <h4 className="text-sm font-semibold text-muted-foreground">{t('nichtGefunden')}</h4>
        <LinkEinfuegen
          onGefunden={(ort, fotos) => {
            onGefunden(ort)
            onFotos(fotos)
          }}
        >
          {onVonHand && (
            <Button type="button" variant="ghost" className="h-11 px-2" onClick={onVonHand}>
              <Pencil className="mr-1.5 h-4 w-4" aria-hidden />
              {t('vonHand')}
            </Button>
          )}
          {onAbbrechen && (
            <Button type="button" variant="ghost" className="h-11 px-2" onClick={onAbbrechen}>
              {tc('cancel')}
            </Button>
          )}
        </LinkEinfuegen>
      </div>
    </div>
  )
}

/** Google Maps lädt nicht: Hinweis über dem Formular; ein Link lässt sich trotzdem einlesen. */
export function GoogleNichtErreichbar({
  onErneut,
  onGefunden,
}: {
  onErneut: () => void
  onGefunden: Gefunden
}) {
  const t = useTranslations('campingplaetze.edit')
  const tc = useTranslations('common')
  return (
    <div role="status" className="flex gap-3 rounded-lg border border-accent-orange bg-[hsl(var(--accent-orange)/0.1)] px-3.5 pb-1.5 pt-3">
      <WifiOff className="mt-0.5 h-5 w-5 shrink-0 text-accent-orange" aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold">{t('googleWeg')}</p>
        <p className="mt-0.5 text-sm text-muted-foreground">{t('googleWegHinweis')}</p>
        <LinkEinfuegen onGefunden={onGefunden}>
          <Button type="button" variant="ghost" className="h-11 px-2" onClick={onErneut}>
            <RefreshCw className="mr-1.5 h-4 w-4" aria-hidden />
            {tc('retry')}
          </Button>
        </LinkEinfuegen>
      </div>
    </div>
  )
}

function LinkEinfuegen({ onGefunden, children }: { onGefunden: Gefunden; children?: React.ReactNode }) {
  const t = useTranslations('campingplaetze.edit')
  const tc = useTranslations('common')
  const [offen, setOffen] = useState(false)
  const [link, setLink] = useState('')
  const [laedt, setLaedt] = useState(false)
  const [fehler, setFehler] = useState<string | null>(null)

  const uebernehmen = async () => {
    if (!link.trim() || laedt) return
    setLaedt(true)
    setFehler(null)
    const ergebnis = await ladeOrtAusLink(link.trim())
    setLaedt(false)
    if ('error' in ergebnis) setFehler(ergebnis.error ?? t('linkFehler'))
    else onGefunden(ergebnis.ort, ergebnis.fotos)
  }

  return (
    <>
      {offen && (
        <div className="space-y-1.5 py-2">
          <Label htmlFor="cp-maps-link">{t('mapsLink')}</Label>
          <div className="flex gap-2">
            <Input
              id="cp-maps-link"
              type="url"
              inputMode="url"
              autoFocus
              value={link}
              placeholder="https://maps.app.goo.gl/…"
              className="h-11 min-w-0 flex-1"
              aria-invalid={fehler ? true : undefined}
              aria-describedby={fehler ? 'cp-maps-link-fehler' : 'cp-maps-link-tipp'}
              onChange={(e) => setLink(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== 'Enter') return
                e.preventDefault()
                void uebernehmen()
              }}
            />
            <Button type="button" className="h-11" disabled={laedt || !link.trim()} onClick={() => void uebernehmen()}>
              {laedt ? tc('loading') : tc('apply')}
            </Button>
          </div>
          {fehler ? (
            <FeldFehler id="cp-maps-link-fehler" text={fehler} />
          ) : (
            <p id="cp-maps-link-tipp" className="text-sm text-muted-foreground">
              {t('mapsLinkTipp')}
            </p>
          )}
        </div>
      )}
      <div className="-ml-2 flex flex-wrap gap-x-2">
        {!offen && (
          <Button type="button" variant="ghost" className="h-11 px-2" onClick={() => setOffen(true)}>
            <Link2 className="mr-1.5 h-4 w-4" aria-hidden />
            {t('linkEinfuegen')}
          </Button>
        )}
        {children}
      </div>
    </>
  )
}

export function FeldFehler({ id, text }: { id: string; text: string | null | undefined }) {
  if (!text) return null
  return (
    <p id={id} role="alert" className="flex gap-1.5 text-sm text-destructive">
      <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
      {text}
    </p>
  )
}
