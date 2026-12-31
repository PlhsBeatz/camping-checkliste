'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ChevronRight, Image as ImageIcon, Map as MapIcon, RefreshCw, TentTree, ThumbsUp } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { toast } from 'sonner'
import { useModulAktiv } from '@/components/auth-provider'
import { BereichsDialog, BereichsZeile, Sprungmarken } from '@/components/bereichs-dialog'
import type { CampingplatzAddressResolve, OrtssucheStatus } from '@/components/campingplatz-address-autocomplete'
import { BewertungBereich, LieblingHinweis } from '@/components/campingplatz-edit/bewertung-bereich'
import { FotosBereich } from '@/components/campingplatz-edit/fotos-bereich'
import { PlatzFelder } from '@/components/campingplatz-edit/platz-felder'
import { GoogleNichtErreichbar, PlatzSuche } from '@/components/campingplatz-edit/platz-suche'
import { PlatzplanBereich } from '@/components/campingplatz-edit/platzplan-bereich'
import { usePlatzFotos } from '@/components/campingplatz-edit/use-platz-fotos'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { apiFehlertext } from '@/lib/api-fehlertext'
import type { ApiResponse } from '@/lib/api-types'
import {
  abweichungenAusOrt,
  abweichungenAusVorschlag,
  fehlendesPflichtfeld,
  formularAus,
  istAusgeblendeterLiebling,
  istNeuGewaehlt,
  leeresFormular,
  mischeAbweichungen,
  mitFundstelle,
  mitNeuenWerten,
  mitOrt,
  speicherFelder,
  type Abweichung,
  type CampingplatzFormular,
  type Fundstelle,
  type PflichtFeld,
} from '@/lib/campingplatz-formular'
import type { Campingplatz } from '@/lib/db/types'
import { formatDate } from '@/lib/i18n/format'
import { parsePlaceFieldChanges, type PlaceFieldChange } from '@/lib/place-field-changes'
import { postSmartSuggestionAction } from '@/lib/smart-suggestion-client'
import type { SmartSuggestion } from '@/lib/smart-suggestions'
import { notifySmartSuggestionsChanged } from '@/lib/smart-suggestions-events'
import { cn } from '@/lib/utils'

const BEREICHE = ['platz', 'bewertung', 'fotos', 'platzplan'] as const
type Bereich = (typeof BEREICHE)[number]
type Fehler = Partial<Record<PflichtFeld | 'suche', string>>

function datumGeprueft(raw: string | null | undefined): string | null {
  if (!raw?.trim()) return null
  const d = new Date(raw.includes('T') ? raw : raw.replace(' ', 'T'))
  if (Number.isNaN(d.getTime())) return null
  return formatDate(d, { day: 'numeric', month: 'long', year: 'numeric' })
}

export type CampingplatzCreatePrefill = Partial<
  Pick<CampingplatzFormular, 'name' | 'webseite' | 'adresse' | 'lat' | 'lng' | 'ort' | 'land' | 'google_place_id'>
>

export interface CampingplatzEditModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** null = neuen Campingplatz anlegen */
  initialCampingplatz: Campingplatz | null
  onSaved: (saved: Campingplatz) => void
  /** Nach Foto-Aktionen: z. B. Listenzeile oder Detailansicht aktualisieren */
  onRefreshCampingplatz?: (id: string) => Promise<void>
  /** Offener place_update-Vorschlag – seine Werte stehen als „Neu gefunden“ zur Wahl */
  pendingSuggestionId?: string | null
  /** Vorausfüllung beim Anlegen (z. B. Share Target) */
  createPrefill?: CampingplatzCreatePrefill | null
}

/**
 * Campingplatz anlegen und bearbeiten in vier Bereichen. „Neu“ beginnt mit der Suche in Google Maps und
 * führt mit „Weiter“ bis zum Anlegen; beim Bearbeiten gilt ein Speichern für alles, auch für Fotos.
 */
export function CampingplatzEditModal({
  open,
  onOpenChange,
  initialCampingplatz,
  onSaved,
  onRefreshCampingplatz,
  pendingSuggestionId = null,
  createPrefill = null,
}: CampingplatzEditModalProps) {
  const t = useTranslations('campingplaetze.edit')
  const tv = useTranslations('campingplaetze.vorhaben')
  const tc = useTranslations('common')
  const googleAn = useModulAktiv('google_dienste')
  const neu = !initialCampingplatz

  const [form, setForm] = useState<CampingplatzFormular>(leeresFormular)
  const [aktiv, setAktiv] = useState<Bereich | null>(neu ? 'platz' : null)
  /** Schon angelegt, aber noch offen, weil Fotos fehlgeschlagen sind */
  const [angelegt, setAngelegt] = useState<Campingplatz | null>(null)
  const [sucheOffen, setSucheOffen] = useState(false)
  const [suche, setSuche] = useState('')
  const [googleWeg, setGoogleWeg] = useState(false)
  const [ausGoogle, setAusGoogle] = useState(false)
  const [abweichungen, setAbweichungen] = useState<Abweichung[]>([])
  const [fundstelle, setFundstelle] = useState<Fundstelle | null>(null)
  const [vorschlagId, setVorschlagId] = useState<string | null>(null)
  const [fehler, setFehler] = useState<Fehler>({})
  const [fokus, setFokus] = useState<{ id: string } | null>(null)
  const [prueft, setPrueft] = useState(false)
  const [heuteGeprueft, setHeuteGeprueft] = useState(false)
  const [suchtPlan, setSuchtPlan] = useState(false)
  const [speichert, setSpeichert] = useState(false)
  const [verwerfenFrage, setVerwerfenFrage] = useState(false)
  /** Zählt Wechsel des Inhalts innerhalb von „Platz“ (Suche, Felder, Vergleich) – dann beginnt er oben */
  const [ansicht, setAnsicht] = useState(0)
  const ausgangRef = useRef('')
  const formRef = useRef(form)
  formRef.current = form
  const rechercheRef = useRef(0)
  const sitzungRef = useRef(0)

  const platzId = initialCampingplatz?.id ?? angelegt?.id ?? null
  const bilder = usePlatzFotos(open, initialCampingplatz?.id ?? null)

  const aendere = (felder: Partial<CampingplatzFormular>) => {
    setForm((prev) => ({ ...prev, ...felder }))
    setFehler((prev) => {
      const rest = { ...prev }
      if ('name' in felder) delete rest.name
      if ('ort' in felder) delete rest.ort
      return rest
    })
  }

  const initialKey =
    initialCampingplatz?.id ??
    (createPrefill
      ? `prefill:${createPrefill.name ?? ''}:${createPrefill.webseite ?? ''}:${createPrefill.lat ?? ''}:${createPrefill.lng ?? ''}`
      : 'new')

  useEffect(() => {
    const sitzung = ++sitzungRef.current
    rechercheRef.current++
    if (!open) return
    const start = initialCampingplatz
      ? formularAus(initialCampingplatz)
      : { ...leeresFormular(), ...createPrefill }
    setForm(start)
    ausgangRef.current = JSON.stringify(start)
    setAktiv(neu ? 'platz' : null)
    setAngelegt(null)
    // Geteilte Orte bringen ihre Angaben schon mit
    setSucheOffen(neu && !createPrefill && googleAn)
    setSuche('')
    setGoogleWeg(false)
    setAusGoogle(false)
    setAbweichungen([])
    setFundstelle(null)
    setVorschlagId(null)
    setFehler({})
    setPrueft(false)
    setHeuteGeprueft(false)
    setSuchtPlan(false)
    setVerwerfenFrage(false)
    if (!pendingSuggestionId) return
    void (async () => {
      try {
        const res = await fetch(`/api/suggestions?id=${encodeURIComponent(pendingSuggestionId)}`)
        const data = (await res.json()) as ApiResponse<SmartSuggestion[]>
        const vorschlag = data.success ? data.data?.[0] : undefined
        if (sitzung !== sitzungRef.current || vorschlag?.kind !== 'place_update') return
        const gefunden = abweichungenAusVorschlag(start, parsePlaceFieldChanges(vorschlag.payload))
        if (gefunden.length === 0) return
        const next = mitNeuenWerten(start, gefunden)
        setForm(next)
        // Den Vorschlag nur anzusehen, ist noch keine Änderung
        ausgangRef.current = JSON.stringify(next)
        setAbweichungen(gefunden)
        setAktiv('platz')
        setAnsicht((n) => n + 1)
      } catch {
        /* Vorschlag optional */
      }
    })()
    // Nur bei Öffnen bzw. Wechsel des Datensatzes neu befüllen (nicht bei jedem Parent-Re-Render).
    // eslint-disable-next-line react-hooks/exhaustive-deps -- initialCampingplatz nur über initialKey
  }, [open, initialKey, pendingSuggestionId])

  // Nach dem Bereichswechsel, sonst ist das Feld noch ausgeblendet
  useEffect(() => {
    if (fokus) document.getElementById(fokus.id)?.focus()
  }, [fokus])

  /** Webseite und KI nach fehlenden Angaben fragen; füllt nur leere Felder. */
  const recherchiere = async (basis: CampingplatzFormular): Promise<'plan' | 'nichts' | 'fehler' | 'veraltet'> => {
    const lauf = ++rechercheRef.current
    setSuchtPlan(true)
    try {
      const res = await fetch('/api/campingplaetze/research-preview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: basis.name,
          webseite: basis.webseite,
          adresse: basis.adresse,
          oeffnungszeiten: basis.oeffnungszeiten,
          platzplan_url: basis.platzplan_url,
          platzplan_url_vorlage: basis.platzplan_url_vorlage,
        }),
      })
      const data = (await res.json()) as ApiResponse<
        Partial<Record<'webseite' | 'platzplan_url' | 'oeffnungszeiten', string | null>>
      >
      if (lauf !== rechercheRef.current) return 'veraltet'
      if (!data.success || !data.data) return 'fehler'
      const gefunden = data.data
      const leeresFuellen = (prev: CampingplatzFormular, feld: 'webseite' | 'platzplan_url' | 'oeffnungszeiten') =>
        prev[feld].trim() ? prev[feld] : (gefunden[feld]?.trim() ?? '')
      setForm((prev) => ({
        ...prev,
        webseite: leeresFuellen(prev, 'webseite'),
        platzplan_url: leeresFuellen(prev, 'platzplan_url'),
        oeffnungszeiten: leeresFuellen(prev, 'oeffnungszeiten'),
      }))
      return gefunden.platzplan_url?.trim() ? 'plan' : 'nichts'
    } catch {
      return lauf === rechercheRef.current ? 'fehler' : 'veraltet'
    } finally {
      if (lauf === rechercheRef.current) setSuchtPlan(false)
    }
  }

  const suchePlatzplan = async () => {
    const ergebnis = await recherchiere(formRef.current)
    if (ergebnis === 'plan') toast.success(t('platzplanGefunden'))
    else if (ergebnis === 'nichts') toast.info(t('platzplanNichtGefunden'))
    else if (ergebnis === 'fehler') toast.error(t('platzplanSucheFehler'))
  }

  const zeigeVergleich = (gefunden: Abweichung[]) => {
    setAbweichungen((alt) => mischeAbweichungen(alt, gefunden))
    setForm((prev) => mitNeuenWerten(prev, gefunden))
    setAktiv('platz')
    setSucheOffen(false)
    setAnsicht((n) => n + 1)
  }

  const uebernehmeOrt = (ort: CampingplatzAddressResolve) => {
    if (!neu) {
      const gefunden = abweichungenAusOrt(formRef.current, ort)
      setFundstelle({ google_place_id: ort.googlePlaceId ?? '', lat: ort.lat, lng: ort.lng })
      if (gefunden.length === 0) toast.success(t('eintragPasst'))
      zeigeVergleich(gefunden)
      return
    }
    const next = mitOrt(formRef.current, ort, ausGoogle)
    setForm(next)
    setAusGoogle(true)
    setGoogleWeg(false)
    setSucheOffen(false)
    setFehler({})
    setAnsicht((n) => n + 1)
    void recherchiere(next)
  }

  const oeffneSuche = () => {
    setSuche('')
    setGoogleWeg(false)
    setSucheOffen(true)
    setAnsicht((n) => n + 1)
    setFokus({ id: 'cp-suche' })
  }

  const vonHand = () => {
    setSucheOffen(false)
    setFehler({})
    if (!form.name.trim() && suche.trim()) aendere({ name: suche.trim() })
    setAnsicht((n) => n + 1)
    setFokus({ id: 'cp-name' })
  }

  const googleStatus = (status: OrtssucheStatus) => {
    if (status !== 'fehler') return
    setGoogleWeg(true)
    setSucheOffen(false)
    if (neu && suche.trim()) setForm((prev) => (prev.name.trim() ? prev : { ...prev, name: suche.trim() }))
  }

  const pruefeDaten = async () => {
    if (!platzId || prueft) return
    const sitzung = sitzungRef.current
    setPrueft(true)
    try {
      const res = await fetch(`/api/campingplaetze/${platzId}/check-updates`, { method: 'POST' })
      const data = (await res.json()) as ApiResponse<{ changes: PlaceFieldChange[]; suggestionId: string | null }>
      if (sitzung !== sitzungRef.current) return
      if (!data.success) {
        toast.error(t('pruefenFehler'), { description: apiFehlertext(data) })
        return
      }
      setHeuteGeprueft(true)
      const gefunden = abweichungenAusVorschlag(formRef.current, data.data?.changes ?? [])
      if (gefunden.length === 0) {
        toast.success(t('keineAbweichungen'))
        return
      }
      if (data.data?.suggestionId) setVorschlagId(data.data.suggestionId)
      zeigeVergleich(gefunden)
    } catch {
      if (sitzung === sitzungRef.current) toast.error(t('pruefenFehler'), { description: tc('networkError') })
    } finally {
      if (sitzung === sitzungRef.current) setPrueft(false)
    }
  }

  /** Zeigt das erste fehlende Pflichtfeld; `true` = alles da */
  const pflichtfelderDa = (): boolean => {
    if (neu && sucheOffen) {
      setAktiv('platz')
      setFehler({ suche: t('fehlt.suche') })
      setFokus({ id: 'cp-suche' })
      return false
    }
    const feld = fehlendesPflichtfeld(form)
    if (!feld) return true
    setAktiv('platz')
    setSucheOffen(false)
    // Im Vergleich ließe sich nichts eintippen
    setAbweichungen((prev) => prev.filter((a) => a.field !== feld))
    setFehler({ [feld]: t(`fehlt.${feld}`) })
    setFokus({ id: `cp-${feld}` })
    return false
  }

  const geaendert = JSON.stringify(form) !== ausgangRef.current || bilder.geaendert

  const schliesse = () => {
    // Angelegt, aber mit fehlenden Fotos geschlossen: Der Platz gehört trotzdem in die Liste
    if (angelegt) onSaved(angelegt)
    onOpenChange(false)
  }

  const speichern = async () => {
    if (speichert || !pflichtfelderDa()) return
    setSpeichert(true)
    try {
      const res = await fetch('/api/campingplaetze', {
        method: platzId ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...(platzId && { id: platzId }),
          ...speicherFelder(mitFundstelle(form, abweichungen, fundstelle)),
          ...(bilder.coverGoogleName !== undefined && { photo_name: bilder.coverGoogleName }),
        }),
      })
      const data = (await res.json()) as ApiResponse<Campingplatz>
      if (!data.success || !data.data) {
        toast.error(tc('saveFailed'), { description: apiFehlertext(data) })
        return
      }
      let gespeichert = data.data
      const mitFotos = bilder.geaendert
      const fehlende = mitFotos ? await bilder.speichere(gespeichert.id) : 0
      if (mitFotos) {
        // Titelbild und Vorschaubild stehen erst nach den Fotos fest
        const detail = await fetch(`/api/campingplaetze/${gespeichert.id}`)
          .then((r) => r.json() as Promise<ApiResponse<{ campingplatz: Campingplatz }>>)
          .catch(() => null)
        gespeichert = detail?.data?.campingplatz ?? gespeichert
      }
      if (platzId) await onRefreshCampingplatz?.(gespeichert.id)

      const annehmen = vorschlagId ?? pendingSuggestionId
      if (annehmen) {
        await postSmartSuggestionAction(annehmen, 'accept').catch(() => undefined)
        notifySmartSuggestionsChanged()
      }

      if (fehlende > 0) {
        toast.error(t('fotosFehlgeschlagen', { count: fehlende }), { description: t('fotosErneut') })
        ausgangRef.current = JSON.stringify(form)
        if (neu) setAngelegt(gespeichert)
        setAktiv('fotos')
        return
      }
      onSaved(gespeichert)
      onOpenChange(false)
    } catch (error) {
      console.error('Failed to save campingplatz:', error)
      toast.error(tc('saveFailed'), { description: tc('networkError') })
    } finally {
      setSpeichert(false)
    }
  }

  const sichtbar = aktiv ?? 'platz'
  const naechster = aktiv === null ? undefined : BEREICHE[BEREICHE.indexOf(aktiv) + 1]
  const lieblingHinweis = istAusgeblendeterLiebling(initialCampingplatz) && form.vorhaben === 'liebling'
  const zeigeSuche = sucheOffen && googleAn
  const neueWerte = abweichungen.filter((a) => istNeuGewaehlt(form, a)).length

  const text = (...teile: (string | false | null | undefined)[]) => teile.filter(Boolean).join(', ')
  const anzahl = (liste: string[]) => liste.filter((p) => p.trim()).length
  const vorteile = anzahl(form.pros)
  const nachteile = anzahl(form.cons)
  const werte: Record<Bereich, string> = {
    platz: text(neu && form.name.trim(), form.ort.trim(), form.bundesland.trim()) || t('wert.keinPlatz'),
    bewertung: text(
      tv(`${form.vorhaben}.name`),
      t(`platzTypen.${form.platz_typ}`),
      vorteile > 0 && t('wert.vorteile', { count: vorteile }),
      nachteile > 0 && t('wert.nachteile', { count: nachteile })
    ),
    fotos: bilder.laedt
      ? tc('loading')
      : text(
          bilder.fotos.length > 0
            ? t('wert.fotos', { count: bilder.fotos.length })
            : bilder.google.length > 0
              ? t('wert.googleFotos', { count: bilder.google.length })
              : t('wert.keineFotos'),
          form.video_link.trim() && t('video')
        ),
    platzplan: suchtPlan
      ? t('researchBusy')
      : form.platzplan_url.trim()
        ? t('wert.planLink')
        : form.platzplan_hinweis.trim() || t('wert.keinPlan'),
  }
  const bereiche = [
    { id: 'platz' as const, titel: t('bereich.platz'), lang: t('bereich.platz'), icon: TentTree },
    { id: 'bewertung' as const, titel: t('bereich.bewertung'), lang: t('bereich.bewertung'), icon: ThumbsUp },
    { id: 'fotos' as const, titel: t('bereich.fotos'), lang: t('bereich.fotosLang'), icon: ImageIcon },
    { id: 'platzplan' as const, titel: t('bereich.platzplan'), lang: t('bereich.platzplan'), icon: MapIcon },
  ]
  const langerTitel = (id: Bereich) => bereiche.find((b) => b.id === id)!.lang
  const geprueftAm = datumGeprueft(initialCampingplatz?.daten_geprueft_am)

  // Alle Bereiche bleiben eingehängt, damit Suche und offene Felder den Wechsel überstehen
  const bereich = (id: Bereich, inhalt: ReactNode) => (
    <div key={id} hidden={sichtbar !== id}>
      {inhalt}
    </div>
  )

  return (
    <>
      <BereichsDialog
        open={open}
        onOpenChange={(next) => {
          if (next || speichert) return
          if (geaendert) setVerwerfenFrage(true)
          else schliesse()
        }}
        onZurueckInUebersicht={() => {
          if (!geaendert && !speichert) return false
          if (!speichert) setVerwerfenFrage(true)
          return true
        }}
        title={neu ? t('titelNeu') : t('titelBearbeiten')}
        titelImBereich={neu ? undefined : form.name.trim() || undefined}
        bereichTitel={langerTitel(sichtbar)}
        aktiv={aktiv}
        onAktivChange={(id) => setAktiv(id as Bereich | null)}
        reihenfolge={BEREICHE}
        ansicht={ansicht}
        uebersicht={
          <div className="space-y-1">
            {bereiche.map((b) => (
              <BereichsZeile
                key={b.id}
                icon={b.icon}
                titel={b.lang}
                wert={werte[b.id]}
                zusatz={b.id === 'platz' && neueWerte > 0 ? t('neueWerte', { count: neueWerte }) : undefined}
                gewaehlt={sichtbar === b.id}
                onClick={() => setAktiv(b.id)}
              />
            ))}
            {lieblingHinweis && (
              <div className="px-2 pt-2">
                <LieblingHinweis />
              </div>
            )}
            {!neu && (
              <div className="px-3 pt-3">
                <div className="space-y-2 border-t border-subtle pt-4">
                  <Button
                    type="button"
                    variant="outline"
                    className="h-11 w-full"
                    disabled={prueft || speichert}
                    onClick={() => void pruefeDaten()}
                  >
                    <RefreshCw className={cn('mr-2 h-4 w-4', prueft && 'motion-safe:animate-spin')} aria-hidden />
                    {prueft ? t('dataChecking') : t('dataCheck')}
                  </Button>
                  <p className="text-[13px] leading-snug text-muted-foreground">
                    {heuteGeprueft ? t('heuteGeprueft') : t('dataCheckHint')}
                    {!heuteGeprueft && geprueftAm && ` ${t('lastChecked', { date: geprueftAm })}`}
                  </p>
                </div>
              </div>
            )}
          </div>
        }
        sprungmarken={
          neu && zeigeSuche && sichtbar === 'platz' ? undefined : (
            <Sprungmarken bereiche={bereiche} aktiv={aktiv} onWechsel={setAktiv} />
          )
        }
        fuss={
          <div className="flex gap-2">
            <Button
              type="button"
              variant="outline"
              className="h-11"
              disabled={speichert}
              onClick={() => (geaendert ? setVerwerfenFrage(true) : schliesse())}
            >
              {tc('cancel')}
            </Button>
            {neu && naechster ? (
              <Button
                type="button"
                className="h-11 min-w-0 flex-1"
                onClick={() => {
                  if (aktiv !== 'platz' || pflichtfelderDa()) setAktiv(naechster)
                }}
              >
                <span className="truncate">{t('weiterZu', { bereich: langerTitel(naechster) })}</span>
                <ChevronRight className="ml-1.5 h-4 w-4 shrink-0" aria-hidden />
              </Button>
            ) : (
              <Button type="button" className="h-11 flex-1" disabled={speichert} onClick={() => void speichern()}>
                {speichert ? tc('savingProgress') : neu && !angelegt ? t('anlegen') : tc('save')}
              </Button>
            )}
          </div>
        }
      >
        {bereich(
          'platz',
          <div className="space-y-6">
            {googleWeg && (
              <GoogleNichtErreichbar
                onErneut={oeffneSuche}
                onGefunden={(ort, fotos) => {
                  uebernehmeOrt(ort)
                  bilder.setGoogle(fotos)
                  setGoogleWeg(false)
                }}
              />
            )}
            {zeigeSuche ? (
              <PlatzSuche
                suche={suche}
                onSucheChange={(wert) => {
                  setSuche(wert)
                  setFehler({})
                }}
                onGefunden={uebernehmeOrt}
                onFotos={bilder.setGoogle}
                onStatus={googleStatus}
                onVonHand={neu ? vonHand : undefined}
                onAbbrechen={neu ? undefined : () => setSucheOffen(false)}
                fehler={fehler.suche ?? null}
              />
            ) : (
              <PlatzFelder
                form={form}
                onChange={aendere}
                abweichungen={abweichungen}
                fehler={fehler}
                ausGoogle={ausGoogle}
                onSuchen={googleAn && !googleWeg ? oeffneSuche : undefined}
                neu={neu}
              />
            )}
          </div>
        )}
        {bereich('bewertung', <BewertungBereich form={form} onChange={aendere} hinweis={lieblingHinweis} />)}
        {bereich(
          'fotos',
          <FotosBereich
            bilder={bilder}
            googlePlaceId={googleAn ? fundstelle?.google_place_id || form.google_place_id : ''}
            videoLink={form.video_link}
            onVideoLinkChange={(video_link) => aendere({ video_link })}
            gesperrt={speichert}
          />
        )}
        {bereich(
          'platzplan',
          <PlatzplanBereich
            key={`${initialKey}:${open}`}
            form={form}
            onChange={aendere}
            sucht={suchtPlan}
            onSuchen={() => void suchePlatzplan()}
          />
        )}
      </BereichsDialog>
      <ConfirmDialog
        open={verwerfenFrage}
        onOpenChange={setVerwerfenFrage}
        title={t('verwerfenTitel')}
        description={neu && !angelegt ? t('verwerfenNeu') : t('verwerfenText')}
        confirmLabel={t('verwerfen')}
        cancelLabel={t('weiterBearbeiten')}
        loadingLabel={t('verwerfen')}
        onConfirm={() => {
          // Erst die Rückfrage, dann der Dialog: Beide räumen am Smartphone ihren Verlaufseintrag selbst weg
          window.setTimeout(schliesse, 150)
        }}
      />
    </>
  )
}
