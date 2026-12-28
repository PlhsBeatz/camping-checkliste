'use client'

import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import { useTranslations } from 'next-intl'
import { MapPin } from 'lucide-react'
import { useModulAktiv } from '@/components/auth-provider'
import { Input } from '@/components/ui/input'
import { importGoogleMapsLibrary } from '@/lib/google-maps-script'
import { cn } from '@/lib/utils'

interface HomeAddressAutocompleteProps {
  /** Für das zugehörige `<Label htmlFor>` */
  id?: string
  value: string
  onChange: (value: string) => void
  /** Mit Koordinaten nach der Auswahl eines Vorschlags, ohne, sobald jemand weitertippt */
  onResolve: (result: { address: string; lat: number | null; lng: number | null }) => void
  placeholder?: string
  inputClassName?: string
}

type Koordinate = number | (() => number)
interface Ort {
  formattedAddress?: string
  location?: { lat?: Koordinate; lng?: Koordinate }
  fetchFields?: (opts: { fields: string[] }) => Promise<unknown>
}
interface Vorschlag {
  text?: { text?: string }
  mainText?: { text?: string }
  secondaryText?: { text?: string }
  toPlace: () => Ort | Promise<Ort>
}
interface PlacesLib {
  AutocompleteSuggestion?: {
    fetchAutocompleteSuggestions: (req: {
      input: string
      sessionToken?: unknown
      language: string
    }) => Promise<{ suggestions?: Array<{ placePrediction?: Vorschlag | null }> }>
  }
  AutocompleteSessionToken?: new () => unknown
}

const WARTEZEIT_MS = 350
const MIN_ZEICHEN = 3
const zahl = (k: Koordinate | undefined) => (typeof k === 'function' ? k() : (k ?? null))

/**
 * Adresseingabe mit Vorschlägen von Google in einer eigenen Liste. Googles fertiges Element öffnet am
 * Smartphone eine dunkle Vollbildansicht, die sich nicht gestalten lässt. Die Liste steht im Lesefluss
 * statt darüber, damit Karten sie nicht abschneiden.
 */
export function HomeAddressAutocomplete({
  id,
  value,
  onChange,
  onResolve,
  placeholder,
  inputClassName,
}: HomeAddressAutocompleteProps) {
  const t = useTranslations('standort.heimat')
  // Modul Google-Dienste aus (#255): schlichtes Adressfeld, kein Maps-Skript
  const googleAn = useModulAktiv('google_dienste')
  const listeId = useId()
  const [places, setPlaces] = useState<PlacesLib | null>(null)
  const [vorschlaege, setVorschlaege] = useState<Vorschlag[]>([])
  const [status, setStatus] = useState<'leer' | 'sucht' | 'fertig' | 'fehler'>('leer')
  const [offen, setOffen] = useState(false)
  const [aktiv, setAktiv] = useState(-1)
  const listeRef = useRef<HTMLDivElement>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  /** Nur die Antwort auf die letzte Anfrage zählt */
  const anfrage = useRef(0)
  /** Google rechnet Suche und Auswahl mit demselben Token als einen Vorgang ab */
  const token = useRef<unknown>(null)

  useEffect(() => {
    if (!googleAn) return
    let abgebrochen = false
    void importGoogleMapsLibrary<PlacesLib>('places').then((lib) => {
      if (!abgebrochen && lib?.AutocompleteSuggestion) setPlaces(lib)
    })
    return () => {
      abgebrochen = true
    }
  }, [googleAn])

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current)
      anfrage.current++
    },
    []
  )

  const suche = googleAn ? places?.AutocompleteSuggestion : undefined
  const sichtbar = offen && status !== 'leer'

  // Die Bildschirmtastatur soll die Vorschläge nicht verdecken
  useEffect(() => {
    if (!sichtbar || vorschlaege.length === 0 || !listeRef.current) return
    const verdeckt = window.innerHeight - (window.visualViewport?.height ?? window.innerHeight)
    listeRef.current.style.scrollMarginBottom = `${Math.max(0, verdeckt) + 8}px`
    listeRef.current.scrollIntoView({ block: 'nearest' })
  }, [sichtbar, vorschlaege])

  const schliesse = useCallback(() => {
    if (timer.current) clearTimeout(timer.current)
    anfrage.current++
    setVorschlaege([])
    setStatus('leer')
    setOffen(false)
    setAktiv(-1)
  }, [])

  const tippe = (text: string) => {
    onChange(text)
    onResolve({ address: text, lat: null, lng: null })
    if (!suche) return
    if (text.trim().length < MIN_ZEICHEN) return schliesse()
    if (timer.current) clearTimeout(timer.current)
    const nr = ++anfrage.current
    setOffen(true)
    setAktiv(-1)
    setStatus('sucht')
    timer.current = setTimeout(async () => {
      try {
        if (!token.current && places?.AutocompleteSessionToken) token.current = new places.AutocompleteSessionToken()
        const r = await suche.fetchAutocompleteSuggestions({
          input: text.trim(),
          sessionToken: token.current ?? undefined,
          language: 'de',
        })
        if (nr !== anfrage.current) return
        setVorschlaege((r.suggestions ?? []).flatMap((s) => s.placePrediction ?? []))
        setStatus('fertig')
      } catch {
        if (nr !== anfrage.current) return
        setVorschlaege([])
        setStatus('fehler')
      }
    }, WARTEZEIT_MS)
  }

  const waehle = async (v: Vorschlag) => {
    if (timer.current) clearTimeout(timer.current)
    const nr = ++anfrage.current
    setStatus('sucht')
    try {
      const ort = await v.toPlace()
      await ort.fetchFields?.({ fields: ['formattedAddress', 'location'] })
      token.current = null
      if (nr !== anfrage.current) return
      const address = ort.formattedAddress ?? v.text?.text ?? value
      onChange(address)
      onResolve({ address, lat: zahl(ort.location?.lat), lng: zahl(ort.location?.lng) })
      schliesse()
    } catch {
      if (nr !== anfrage.current) return
      setVorschlaege([])
      setStatus('fehler')
    }
  }

  const taste = (e: KeyboardEvent) => {
    if (!sichtbar) return
    const n = vorschlaege.length
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      schliesse()
    } else if (e.key === 'Enter') {
      // Das Formular darum herum erst absenden, wenn die Liste zu ist
      e.preventDefault()
      const v = vorschlaege[aktiv]
      if (v) void waehle(v)
    } else if (n > 0 && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      e.preventDefault()
      setAktiv((a) => (e.key === 'ArrowDown' ? (a + 1) % n : a <= 0 ? n - 1 : a - 1))
    }
  }

  const mitListe = sichtbar && vorschlaege.length > 0
  return (
    <div className="w-full min-w-0 space-y-2">
      <Input
        id={id}
        value={value}
        onChange={(e) => tippe(e.target.value)}
        onFocus={() => setOffen(true)}
        onBlur={() => setOffen(false)}
        onKeyDown={taste}
        placeholder={placeholder ?? t('placeholderDefault')}
        autoComplete="off"
        className={cn('min-w-0', inputClassName)}
        {...(suche && {
          role: 'combobox',
          'aria-autocomplete': 'list' as const,
          'aria-expanded': mitListe,
          'aria-controls': mitListe ? listeId : undefined,
          'aria-activedescendant': mitListe && aktiv >= 0 ? `${listeId}-${aktiv}` : undefined,
        })}
      />
      {sichtbar && (
        <div
          ref={listeRef}
          className="overflow-hidden rounded-xl border border-subtle bg-card shadow-sm"
          // Der Fokus bleibt im Feld, sonst schlösse der Fingertipp die Liste vor der Auswahl
          onMouseDown={(e) => e.preventDefault()}
        >
          {mitListe ? (
            <>
              <ul id={listeId} role="listbox" aria-label={t('vorschlaege')} className="divide-y divide-border">
                {vorschlaege.map((v, i) => (
                  <li
                    key={i}
                    id={`${listeId}-${i}`}
                    role="option"
                    aria-selected={i === aktiv}
                    className={cn(
                      'flex min-h-14 cursor-pointer items-center gap-3 px-3 py-2 hover:bg-muted',
                      i === aktiv && 'bg-muted'
                    )}
                    onClick={() => void waehle(v)}
                  >
                    <MapPin aria-hidden className="h-5 w-5 shrink-0 text-brand-heading" />
                    <span className="min-w-0">
                      <span className="block truncate font-semibold">{v.mainText?.text ?? v.text?.text}</span>
                      {v.secondaryText?.text && (
                        <span className="block truncate text-sm text-muted-foreground">{v.secondaryText.text}</span>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
              {/* Vorgeschriebene Quellenangabe: Wortlaut unverändert, nicht übersetzen, nicht umbrechen */}
              <p
                translate="no"
                className="whitespace-nowrap border-t border-border px-3 py-1.5 text-right text-xs text-foreground"
              >
                {'Google Maps'}
              </p>
            </>
          ) : (
            <p role="status" className="px-3 py-3 text-sm text-muted-foreground">
              {t(status === 'sucht' ? 'sucht' : status === 'fehler' ? 'suchfehler' : 'keineTreffer')}
            </p>
          )}
        </div>
      )}
    </div>
  )
}
