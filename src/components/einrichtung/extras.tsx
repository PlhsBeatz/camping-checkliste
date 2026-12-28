'use client'

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { ArrowRight, CalendarDays, Check, ChevronLeft, Home, Info, SlidersHorizontal, Users } from 'lucide-react'
import { useAuth } from '@/components/auth-provider'
import { HomeAddressAutocomplete } from '@/components/home-address-autocomplete'
import { StayDateRangePicker } from '@/components/stay-date-range-picker'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { notifyVacationSearchParamChanged } from '@/hooks/use-vacation-search-param'
import { useNetworkStatus } from '@/hooks/use-network-status'
import { ApiQueryError, fetchApiData } from '@/lib/api-query'
import { apiFehlertext } from '@/lib/api-fehlertext'
import type { EquipmentItem, Mitreisender, Vacation } from '@/lib/db/types'
import {
  EXTRAS,
  LETZTER_PFLICHTSCHRITT,
  VORGEWAEHLTE_MODULE,
  type EinrichtungExtras,
  type EinrichtungMitpacker,
  type Extra,
} from '@/lib/einrichtung'
import { MODUL_FREMD_API, type Modul } from '@/lib/module'
import { packingAddFromEquipment } from '@/lib/packing-item-from-equipment'
import { queryKeys } from '@/lib/query-keys'
import { DEFAULT_INVITE_ROLE } from '@/lib/user-roles'
import { cn } from '@/lib/utils'
import { AVATARFARBEN, FELD } from './schritte'
import { Flaeche, Symbolkachel } from './bausteine'
import { KNOPF, KNOPF_LEISE, Laden, Rahmen, Schritt } from './rahmen'
import type { SzeneStand, Tageszeit } from './stellplatz-szene'

const ABSCHLUSS = 'abschluss'
type Station = Extra | typeof ABSCHLUSS

const TAGESZEIT: Record<Station, Tageszeit> = {
  heimatadresse: 'gold',
  funktionen: 'gold',
  mitpacker: 'daemmer',
  urlaub: 'daemmer',
  abschluss: 'nacht',
}

const EXTRA_ICON = { heimatadresse: Home, funktionen: SlidersHorizontal, mitpacker: Users, urlaub: CalendarDays }

/** Schritt über die Adresse wechseln – ohne Serveranfrage, der Zurück-Knopf des Browsers funktioniert */
export function zeigeExtra(ziel: Station | 'weiter', ersetzen = false) {
  const url = `/einrichtung?extra=${ziel}`
  if (ersetzen) window.history.replaceState(null, '', url)
  else window.history.pushState(null, '', url)
}

/** Schreibt an eine Route, deren Antwort außer `success` nichts Verwertbares enthält */
async function schreibe(url: string, method: 'POST' | 'PUT', body: object): Promise<Record<string, unknown>> {
  const res = await fetch(url, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const json = (await res.json().catch(() => ({}))) as Record<string, unknown> & { success?: boolean }
  if (!res.ok || !json.success) throw new ApiQueryError(apiFehlertext(json) ?? '', res.status)
  return json
}

interface Steuerung {
  daten: EinrichtungExtras
  marke: string
  erreicht: number
  fokus: boolean
  zurueck?: () => void
  /** Weiter zum nächsten offenen Extra; nach dem Speichern erst den Stand neu laden */
  naechstes: (gespeichert: boolean) => Promise<void>
  neuLaden: () => Promise<unknown>
  beenden: { text: string; onClick: () => void }
}

/** Gemeinsamer Aufbau eines Extras: speichern mit Sperre und Meldung, sonst überspringen */
function ExtraSchritt({
  extra,
  steuerung: s,
  bereit,
  knopf,
  speichern,
  children,
}: {
  extra: Extra
  steuerung: Steuerung
  bereit: boolean
  /** Beschriftung des Speichern-Knopfs, sonst „Weiter“ */
  knopf?: string
  speichern: () => Promise<void>
  children: ReactNode
}) {
  const t = useTranslations('einrichtung')
  const { online } = useNetworkStatus()
  const [busy, setBusy] = useState(false)
  const [fehler, setFehler] = useState<string | null>(null)

  const absenden = async (e: FormEvent) => {
    e.preventDefault()
    // Dialoge (Kalender) liegen im React-Baum dieses Formulars, ihr Absenden kommt hier mit an
    if (e.target !== e.currentTarget || !bereit || busy || !online) return
    setBusy(true)
    setFehler(null)
    try {
      await speichern()
      await s.naechstes(true)
    } catch (err) {
      setFehler((err instanceof ApiQueryError && err.message) || t('fehler'))
      // Zum Beispiel hat der Betreiber inzwischen ein Modul gesperrt
      if (err instanceof ApiQueryError && err.status === 409) await s.neuLaden()
    } finally {
      setBusy(false)
    }
  }

  return (
    <Schritt
      schluessel={extra}
      fokusBeimStart={s.fokus}
      onSubmit={(e) => void absenden(e)}
      marke={s.marke}
      pflicht={LETZTER_PFLICHTSCHRITT}
      extras={s.erreicht}
      extrasGesamt={s.daten.extras.length}
      beenden={s.beenden}
      frage={t(`extras.${extra}.frage`)}
      einleitung={t(`extras.${extra}.einleitung`)}
      meldung={fehler ?? (online ? null : t('offline'))}
      fuss={
        <div className="flex items-center gap-2">
          {s.zurueck && (
            <Button
              type="button"
              variant="outline"
              aria-label={t('zurueck')}
              disabled={busy}
              className="h-[52px] w-[52px] shrink-0 rounded-xl p-0"
              onClick={s.zurueck}
            >
              <ChevronLeft aria-hidden className="h-6 w-6" />
            </Button>
          )}
          <Button
            type="button"
            variant="ghost"
            disabled={busy}
            className={cn(KNOPF_LEISE, 'ml-auto px-4')}
            onClick={() => void s.naechstes(false)}
          >
            {t('extras.ueberspringen')}
          </Button>
          <Button type="submit" disabled={!bereit || busy || !online} className={cn(KNOPF, 'min-w-32 px-6')}>
            {busy ? t('speichert') : (knopf ?? t('weiter'))}
          </Button>
        </div>
      }
    >
      {children}
    </Schritt>
  )
}

function Hinweis({ children }: { children: ReactNode }) {
  return (
    <p className="flex items-start gap-3 rounded-xl bg-brand-muted px-4 py-3 text-sm">
      <Info aria-hidden className="mt-0.5 h-5 w-5 shrink-0" />
      <span>{children}</span>
    </p>
  )
}

/** Zeile mit Schalter; die Erklärung gehört für Screenreader zum Schalter */
function SchalterZeile(p: {
  id: string
  titel: string
  text: string
  an: boolean
  disabled?: boolean
  onChange: (an: boolean) => void
}) {
  return (
    <div className="flex min-h-16 items-center justify-between gap-4 py-2.5">
      <div className="min-w-0">
        <Label htmlFor={p.id} className="text-base font-semibold">
          {p.titel}
        </Label>
        <p id={`${p.id}-text`} className="text-sm text-muted-foreground">
          {p.text}
        </p>
      </div>
      <Switch
        id={p.id}
        aria-describedby={`${p.id}-text`}
        checked={p.an}
        disabled={p.disabled}
        onCheckedChange={p.onChange}
      />
    </div>
  )
}

function HeimatSchritt({ steuerung }: { steuerung: Steuerung }) {
  const t = useTranslations('einrichtung.extras.heimatadresse')
  const { user, refetch } = useAuth()
  const queryClient = useQueryClient()
  // Admins sehen den Schritt nur bei eingeschaltetem Modul, schalten dürfen sie es nicht
  const googleAn = steuerung.daten.module.find((m) => m.modul === 'google_dienste')?.aktiv ?? true
  const [schaltet, setSchaltet] = useState(false)
  const [schaltFehler, setSchaltFehler] = useState(false)
  // Schon bekannt, etwa aus einem anderen Team – gilt, bis jemand etwas eingibt
  const konto = useQuery({
    queryKey: queryKeys.profile.homeLocation(user?.id ?? null),
    enabled: !!user,
    queryFn: () =>
      fetchApiData<{ heimat_adresse: string | null; heimat_lat: number | null; heimat_lng: number | null }>(
        '/api/profile/home-location'
      ),
  }).data
  const [eingabe, setEingabe] = useState<{ address: string; lat: number | null; lng: number | null } | null>(null)
  const { address: adresse, lat, lng } = eingabe ?? {
    address: konto?.heimat_adresse ?? '',
    lat: konto?.heimat_lat ?? null,
    lng: konto?.heimat_lng ?? null,
  }
  const ort = lat !== null && lng !== null ? { lat, lng } : null

  const schalte = async (aktiv: boolean) => {
    setSchaltet(true)
    setSchaltFehler(false)
    try {
      await schreibe('/api/module', 'PUT', { modul: 'google_dienste', aktiv })
      // Das Adressfeld kennt das Modul aus der Anmeldung
      await refetch()
    } catch {
      setSchaltFehler(true)
    }
    await steuerung.neuLaden()
    setSchaltet(false)
  }

  return (
    <ExtraSchritt
      extra="heimatadresse"
      steuerung={steuerung}
      bereit={googleAn && ort !== null}
      speichern={async () => {
        // Unverändert nicht erneut speichern: Das würde alle berechneten Strecken verwerfen
        if (!eingabe) return
        await schreibe('/api/profile/home-location', 'PUT', { heimatAdresse: adresse, ...ort })
        void queryClient.invalidateQueries({ queryKey: queryKeys.profile.homeLocation(user?.id ?? null) })
      }}
    >
      <div className="space-y-4">
        {steuerung.daten.module.length > 0 && (
          <Flaeche className="px-4">
            <SchalterZeile
              id="einrichtung-google"
              titel={t('google')}
              text={t('googleText')}
              an={googleAn}
              disabled={schaltet}
              onChange={(an) => void schalte(an)}
            />
          </Flaeche>
        )}
        {schaltFehler && (
          <p role="alert" className="text-sm text-destructive-text">
            {t('googleFehler')}
          </p>
        )}
        {googleAn && (
          <div className="space-y-1.5">
            <Label htmlFor="einrichtung-adresse">{t('adresse')}</Label>
            <HomeAddressAutocomplete
              id="einrichtung-adresse"
              inputClassName={FELD}
              value={adresse}
              onChange={(address) => setEingabe({ address, lat: null, lng: null })}
              onResolve={setEingabe}
              placeholder={t('platzhalter')}
            />
            <p aria-live="polite" className="flex items-center gap-1.5 text-sm text-muted-foreground">
              {ort && <Check aria-hidden className="h-4 w-4 shrink-0 text-brand-heading" />}
              {t(!ort ? 'auswaehlen' : eingabe ? 'gefunden' : 'ausKonto')}
            </p>
          </div>
        )}
        <Hinweis>{t('nurDu')}</Hinweis>
      </div>
    </ExtraSchritt>
  )
}

function FunktionenSchritt({ steuerung }: { steuerung: Steuerung }) {
  const t = useTranslations('einrichtung.extras.funktionen')
  const tm = useTranslations('module')
  const { refetch } = useAuth()
  const { module, extras, moduleEingeschraenkt } = steuerung.daten
  const [auswahl, setAuswahl] = useState<ReadonlySet<Modul>>(() => {
    const neu = !extras.find((e) => e.extra === 'funktionen')?.erledigt
    return new Set(module.filter((m) => m.aktiv || (neu && VORGEWAEHLTE_MODULE.includes(m.modul))).map((m) => m.modul))
  })
  return (
    <ExtraSchritt
      extra="funktionen"
      steuerung={steuerung}
      bereit
      speichern={async () => {
        await schreibe('/api/onboarding/extras', 'POST', {
          aktion: 'funktionen',
          // Nur, was angeboten wird: Ein inzwischen gesperrtes Modul fällt nach dem Neuladen heraus
          module: module.filter((m) => auswahl.has(m.modul)).map((m) => m.modul),
        })
        await refetch()
      }}
    >
      <div className="space-y-4">
        <Flaeche className="divide-y divide-border px-4">
          {module.map(({ modul }) => (
            <SchalterZeile
              key={modul}
              id={`einrichtung-modul-${modul}`}
              titel={tm(`name.${modul}`)}
              text={
                MODUL_FREMD_API[modul]
                  ? `${tm(`beschreibung.${modul}`)}. ${tm('fremdApiHinweis')}.`
                  : tm(`beschreibung.${modul}`)
              }
              an={auswahl.has(modul)}
              onChange={(an) =>
                setAuswahl((alt) => {
                  const neu = new Set(alt)
                  if (an) neu.add(modul)
                  else neu.delete(modul)
                  return neu
                })
              }
            />
          ))}
        </Flaeche>
        {moduleEingeschraenkt && <Hinweis>{t('eingeschraenkt')}</Hinweis>}
      </div>
    </ExtraSchritt>
  )
}

function MitpackerZeile({
  person,
  farbe,
  link,
  onLink,
}: {
  person: EinrichtungMitpacker
  farbe: string
  link?: string
  onLink: (link: string) => void
}) {
  const t = useTranslations('einrichtung.extras.mitpacker')
  const tf = useTranslations('einrichtung')
  const { online } = useNetworkStatus()
  const [busy, setBusy] = useState(false)
  const [meldung, setMeldung] = useState<{ text: string; fehler?: boolean } | null>(null)

  const einladen = async () => {
    setBusy(true)
    setMeldung(null)
    try {
      const r = await schreibe('/api/auth/invite', 'POST', { mitreisenderId: person.id, role: DEFAULT_INVITE_ROLE })
      onLink(String(r.link))
    } catch (e) {
      setMeldung({ text: (e instanceof ApiQueryError && e.message) || tf('fehler'), fehler: true })
    } finally {
      setBusy(false)
    }
  }
  const weitergeben = async (url: string) => {
    if (navigator.share) {
      // Abbrechen im Teilen-Dialog ist kein Fehler
      await navigator.share({ title: 'CampCheck', text: t('teilenText', { name: person.name }), url }).catch(() => {})
      return
    }
    try {
      await navigator.clipboard.writeText(url)
      setMeldung({ text: t('kopiert') })
    } catch {
      setMeldung({ text: t('kopierenFehler'), fehler: true })
    }
  }

  return (
    <li className="space-y-2 py-2.5">
      <div className="flex min-h-11 items-center gap-3">
        <span
          aria-hidden
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full font-bold text-white"
          style={{ backgroundColor: farbe }}
        >
          {person.name.trim().charAt(0).toUpperCase()}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate font-semibold">{person.name}</span>
          <span className="block text-sm text-muted-foreground">
            {person.verknuepft
              ? t('hatZugang')
              : link || person.eingeladen
                ? t('eingeladen')
                : person.kind
                  ? t('kind')
                  : t('erwachsen')}
          </span>
        </span>
        {!person.verknuepft && !link && (
          <Button
            type="button"
            variant="outline"
            disabled={busy || !online}
            className="h-11 shrink-0 rounded-xl px-4"
            aria-label={t(person.eingeladen ? 'neuerLinkVon' : 'einladenVon', { name: person.name })}
            onClick={() => void einladen()}
          >
            {person.eingeladen ? t('neuerLink') : t('einladen')}
          </Button>
        )}
      </div>
      {link && (
        <div className="flex gap-2">
          <Input readOnly value={link} aria-label={t('linkVon', { name: person.name })} className="h-11 text-sm" />
          <Button
            type="button"
            className="h-11 shrink-0 rounded-xl px-4"
            aria-label={t('weitergebenVon', { name: person.name })}
            onClick={() => void weitergeben(link)}
          >
            {t('weitergeben')}
          </Button>
        </div>
      )}
      <p
        aria-live="polite"
        className={cn('text-sm', meldung?.fehler && 'text-destructive-text', !meldung && 'sr-only')}
      >
        {meldung?.text}
      </p>
    </li>
  )
}

function MitpackerSchritt({ steuerung }: { steuerung: Steuerung }) {
  const t = useTranslations('einrichtung.extras.mitpacker')
  const { user } = useAuth()
  /** Der Link ist nur direkt nach dem Erstellen bekannt */
  const [links, setLinks] = useState<Record<string, string>>({})
  const personen = steuerung.daten.personen.filter((p) => p.id !== user?.mitreisender_id)
  return (
    <ExtraSchritt
      extra="mitpacker"
      steuerung={steuerung}
      bereit={personen.some((p) => p.verknuepft || p.eingeladen || links[p.id])}
      speichern={async () => {}}
    >
      <div className="space-y-4">
        <Flaeche className="px-4">
          <ul className="divide-y divide-border">
            {personen.map((p, i) => (
              <MitpackerZeile
                key={p.id}
                person={p}
                farbe={AVATARFARBEN[(i + 1) % AVATARFARBEN.length] ?? ''}
                link={links[p.id]}
                onLink={(link) => setLinks((alt) => ({ ...alt, [p.id]: link }))}
              />
            ))}
          </ul>
        </Flaeche>
        <Hinweis>{t('hinweis')}</Hinweis>
      </div>
    </ExtraSchritt>
  )
}

/** Übernimmt alles mit „Immer dabei“ in die Packliste und liefert die Anzahl */
async function fuellePackliste(urlaub: Vacation): Promise<number> {
  const [mitreisende, ausruestung] = await Promise.all([
    fetchApiData<Mitreisender[]>(`/api/mitreisende?vacationId=${encodeURIComponent(urlaub.id)}`, { cache: 'no-store' }),
    fetchApiData<EquipmentItem[]>('/api/equipment-by-tags?includeStandard=true', { cache: 'no-store' }),
  ])
  if (ausruestung.length === 0) return 0
  const r = await fetchApiData<{ added: number }>('/api/packing-items/batch', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      vacationId: urlaub.id,
      items: ausruestung.map((a) => ({ gegenstandId: a.id, ...packingAddFromEquipment(a, urlaub, mitreisende) })),
    }),
  })
  return r.added
}

interface NeuerUrlaub {
  id: string
  titel: string
  /** Einträge auf der Packliste */
  eintraege: number
}

function UrlaubSchritt({ steuerung, onAngelegt }: { steuerung: Steuerung; onAngelegt: (urlaub: NeuerUrlaub) => void }) {
  const t = useTranslations('einrichtung.extras.urlaub')
  const queryClient = useQueryClient()
  const [titel, setTitel] = useState('')
  const [ziel, setZiel] = useState('')
  const [zeitraum, setZeitraum] = useState({ start: '', ende: '' })
  const [fuellen, setFuellen] = useState(true)
  /** Schon angelegt, aber ein Folgeschritt schlug fehl: beim nächsten Versuch ändern statt doppelt anlegen */
  const angelegt = useRef<string | null>(null)

  const speichern = async () => {
    const urlaub = await fetchApiData<Vacation>('/api/vacations', {
      method: angelegt.current ? 'PUT' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...(angelegt.current ? { id: angelegt.current } : {}),
        titel: titel.trim(),
        startdatum: zeitraum.start,
        enddatum: zeitraum.ende,
        reiseziel_name: ziel.trim(),
      }),
    })
    angelegt.current = urlaub.id
    await schreibe('/api/mitreisende', 'PUT', {
      vacationId: urlaub.id,
      mitreisendeIds: steuerung.daten.personen.map((p) => p.id),
    })
    // Erst mit den Personen steht fest, wessen Fahrzeuge infrage kommen
    await schreibe('/api/vacations/transports', 'PUT', { vacationId: urlaub.id, ensureDefaults: true })
    const eintraege = fuellen ? await fuellePackliste(urlaub) : 0
    onAngelegt({ id: urlaub.id, titel: urlaub.titel, eintraege })
    void queryClient.invalidateQueries({ queryKey: queryKeys.vacations.list })
  }

  return (
    <ExtraSchritt
      extra="urlaub"
      steuerung={steuerung}
      bereit={!!titel.trim() && !!zeitraum.start && !!zeitraum.ende}
      knopf={t('anlegen')}
      speichern={speichern}
    >
      <div className="space-y-4">
        <div className="space-y-1.5">
          <Label htmlFor="einrichtung-titel">{t('titel')}</Label>
          <Input
            id="einrichtung-titel"
            value={titel}
            maxLength={200}
            placeholder={t('titelBeispiel')}
            autoComplete="off"
            onChange={(e) => setTitel(e.target.value)}
            className={FELD}
          />
        </div>
        <div role="group" aria-labelledby="einrichtung-zeitraum" className="space-y-1.5">
          <p id="einrichtung-zeitraum" className="text-sm font-medium">
            {t('zeitraum')}
          </p>
          <StayDateRangePicker
            startDatum={zeitraum.start}
            endDatum={zeitraum.ende}
            onChange={(start, ende) => setZeitraum({ start, ende })}
            dialogTitle={t('zeitraumWaehlen')}
            emptyLabel={t('zeitraumWaehlen')}
            buttonClassName="h-12 w-full rounded-xl text-base"
            size="default"
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="einrichtung-ziel">{t('ziel')}</Label>
          <Input
            id="einrichtung-ziel"
            value={ziel}
            maxLength={300}
            placeholder={t('zielBeispiel')}
            autoComplete="off"
            onChange={(e) => setZiel(e.target.value)}
            className={FELD}
          />
        </div>
        <Flaeche className="px-4">
          <SchalterZeile
            id="einrichtung-fuellen"
            titel={t('fuellen')}
            text={t('fuellenText')}
            an={fuellen}
            onChange={setFuellen}
          />
        </Flaeche>
      </div>
    </ExtraSchritt>
  )
}

function Abschluss({ steuerung, urlaub }: { steuerung: Steuerung; urlaub: NeuerUrlaub | null }) {
  const t = useTranslations('einrichtung.extras')
  const router = useRouter()
  const zurPackliste = () => {
    if (urlaub) sessionStorage.setItem('packlistVacationId', urlaub.id)
    router.push(urlaub ? `/packliste?vacation=${encodeURIComponent(urlaub.id)}` : '/packliste')
    notifyVacationSearchParamChanged()
  }
  const urlaubDa = steuerung.daten.extras.some((e) => e.extra === 'urlaub' && e.erledigt)
  return (
    <Schritt
      schluessel={ABSCHLUSS}
      fokusBeimStart={steuerung.fokus}
      onSubmit={(e) => e.preventDefault()}
      marke={steuerung.marke}
      pflicht={LETZTER_PFLICHTSCHRITT}
      extras={steuerung.daten.extras.length}
      extrasGesamt={steuerung.daten.extras.length}
      frage={t('abschluss.frage')}
      einleitung={t('abschluss.einleitung')}
      fuss={
        <div className="flex flex-col gap-2">
          {urlaubDa && (
            <Button type="button" className={KNOPF} onClick={zurPackliste}>
              {t('abschluss.packliste')}
              <ArrowRight aria-hidden className="ml-2 h-5 w-5" />
            </Button>
          )}
          <Button
            type="button"
            variant={urlaubDa ? 'ghost' : 'default'}
            className={urlaubDa ? KNOPF_LEISE : KNOPF}
            onClick={() => router.push('/')}
          >
            {t('abschluss.app')}
          </Button>
        </div>
      }
    >
      <Flaeche className="px-4">
        <ul className="divide-y divide-border">
          {steuerung.daten.extras.map(({ extra, erledigt }) => (
            <li key={extra} className="flex min-h-[72px] items-center gap-4 py-2">
              <Symbolkachel icon={EXTRA_ICON[extra]} />
              <span className="min-w-0 flex-1">
                <span className="block font-semibold">{t(`${extra}.name`)}</span>
                <span className="block text-sm text-muted-foreground">
                  {!erledigt
                    ? t('abschluss.offen')
                    : extra === 'urlaub' && urlaub
                      ? t('abschluss.urlaub', { titel: urlaub.titel, anzahl: urlaub.eintraege })
                      : t(`${extra}.erledigt`)}
                </span>
              </span>
              {erledigt && <Check aria-hidden className="h-6 w-6 shrink-0 text-brand-heading" />}
            </li>
          ))}
        </ul>
      </Flaeche>
    </Schritt>
  )
}

/**
 * Extras nach den Pflichtschritten: jedes einzeln überspringbar und über `?extra=…` direkt erreichbar
 * (Karte auf „Heute“). `weiter` öffnet das erste offene.
 */
export function ExtrasAblauf({ extra }: { extra: string }) {
  const t = useTranslations('einrichtung')
  const router = useRouter()
  const query = useQuery({
    queryKey: queryKeys.einrichtung.extras,
    queryFn: () => fetchApiData<EinrichtungExtras>('/api/onboarding/extras', { cache: 'no-store' }),
    staleTime: 0,
  })
  const [urlaub, setUrlaub] = useState<NeuerUrlaub | null>(null)
  /** Nach dem ersten Wechsel springt der Fokus auf die neue Frage */
  const [gewechselt, setGewechselt] = useState(false)

  const daten = query.data
  const gueltig = daten?.extras ?? []
  const station: Station =
    extra === ABSCHLUSS
      ? ABSCHLUSS
      : (gueltig.find((e) => e.extra === extra)?.extra ?? gueltig.find((e) => !e.erledigt)?.extra ?? ABSCHLUSS)

  // „weiter“ und ungültige Werte festschreiben, sonst spränge der Schritt nach dem Neuladen von selbst
  const geladen = !!daten
  const ohneExtras = geladen && gueltig.length === 0
  useEffect(() => {
    if (ohneExtras) router.replace('/')
    else if (geladen && station !== extra) zeigeExtra(station, true)
  }, [ohneExtras, geladen, station, extra, router])

  if (query.isError && !daten) {
    return (
      <Rahmen szene={{ tageszeit: 'gold', reiseart: null, personen: 0, auto: false, lager: true }}>
        <div role="alert" className="mx-auto max-w-[620px] space-y-4 px-4 py-8 lg:py-24">
          <p>{t('ladefehler')}</p>
          <Button className="h-12 rounded-xl px-6 text-base" onClick={() => void query.refetch()}>
            {t('nochmal')}
          </Button>
        </div>
      </Rahmen>
    )
  }
  if (!daten || ohneExtras) return <Laden />

  const index = gueltig.findIndex((e) => e.extra === station)
  const erledigt = (e: Extra) => gueltig.some((g) => g.extra === e && g.erledigt)
  const gehe = (ziel: Station) => {
    setGewechselt(true)
    zeigeExtra(ziel)
  }
  const vorher = gueltig[index - 1]?.extra
  const steuerung: Steuerung = {
    daten,
    marke:
      station === ABSCHLUSS ? t('extras.fertig') : t('extras.fortschritt', { nr: index + 1, gesamt: gueltig.length }),
    erreicht: index + 1,
    fokus: gewechselt,
    zurueck: vorher && (() => gehe(vorher)),
    naechstes: async (gespeichert) => {
      const extras = (gespeichert && (await query.refetch()).data?.extras) || gueltig
      const danach = EXTRAS.slice(EXTRAS.indexOf(station as Extra) + 1)
      gehe(extras.find((e) => !e.erledigt && danach.includes(e.extra))?.extra ?? ABSCHLUSS)
    },
    neuLaden: () => query.refetch(),
    beenden: { text: t('extras.beenden'), onClick: () => router.push('/') },
  }
  const reihe = station === ABSCHLUSS ? EXTRAS.length : EXTRAS.indexOf(station)
  const szene: SzeneStand = {
    tageszeit: TAGESZEIT[station],
    reiseart: daten.reiseart,
    personen: daten.personen.length,
    auto: daten.reiseart !== 'wohnmobil',
    lager: true,
    schild: erledigt('heimatadresse'),
    gast: erledigt('mitpacker'),
    feuer: reihe >= EXTRAS.indexOf('urlaub'),
  }

  return (
    <Rahmen szene={szene} beenden={station === ABSCHLUSS ? undefined : steuerung.beenden}>
      {station === 'heimatadresse' && <HeimatSchritt steuerung={steuerung} />}
      {station === 'funktionen' && <FunktionenSchritt steuerung={steuerung} />}
      {station === 'mitpacker' && <MitpackerSchritt steuerung={steuerung} />}
      {station === 'urlaub' && <UrlaubSchritt steuerung={steuerung} onAngelegt={setUrlaub} />}
      {station === ABSCHLUSS && <Abschluss steuerung={steuerung} urlaub={urlaub} />}
    </Rahmen>
  )
}
