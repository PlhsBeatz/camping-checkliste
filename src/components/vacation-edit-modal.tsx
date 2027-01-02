'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { addDays, format } from 'date-fns'
import { useTranslations } from 'next-intl'
import { Car, CalendarDays, ListChecks, Plus, TriangleAlert, Users } from 'lucide-react'
import { toast } from 'sonner'
import { FeldFehler, useFeldFehler } from '@/components/ui/feld-fehler'
import { SegmentZeile } from '@/components/auswahl-felder'
import { BereichsDialog, BereichsZeile } from '@/components/bereichs-dialog'
import { buchungAusAufenthalt, speichereBuchung } from '@/components/buchungs-formular'
import { CampingplatzEditModal } from '@/components/campingplatz-edit-modal'
import { ZeilenSkeleton } from '@/components/list-skeleton'
import { StayDateRangePicker } from '@/components/stay-date-range-picker'
import { Button } from '@/components/ui/button'
import { CalendarDatePicker } from '@/components/ui/calendar-date-picker'
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { MitreisendeAuswahl } from '@/components/urlaub-bearbeiten/mitreisende-auswahl'
import { NaechteBalken } from '@/components/urlaub-bearbeiten/naechte-balken'
import { StationBereich, type StayDraft } from '@/components/urlaub-bearbeiten/station-bereich'
import { UrlaubTransportManager, type FahrzeugAuswahl } from '@/components/urlaub-transport-manager'
import { useCampingplaetzeQuery, useMitreisendeQuery } from '@/hooks/use-stammdaten-queries'
import { apiFehlertext } from '@/lib/api-fehlertext'
import type { ApiResponse } from '@/lib/api-types'
import { formatBookingMoney } from '@/lib/booking-format'
import type { StayBookingFields } from '@/lib/booking-types'
import type { Campingplatz, Mitreisender, Vacation, VacationCampingStay } from '@/lib/db/types'
import { compareText, dateFnsLocale, formatLand } from '@/lib/i18n/format'
import {
  cacheVacationTransports,
  enqueueSync,
  getCachedVacationMitreisende,
  getCachedVacations,
} from '@/lib/offline-sync'
import { isOffline, meldeOffline } from '@/lib/offline-toast'
import { berechneRestzahlung } from '@/lib/restzahlung'
import { berechneEtappen } from '@/lib/urlaub-etappen'
import { deriveReisezielName } from '@/lib/vacation-helpers'

export type VacationEditModalProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  vacationId?: string | null
  onSaved?: (result: {
    vacation: Vacation
    campingplaetze: Campingplatz[]
    isNew: boolean
  }) => void
}

type VacationEditResponse = {
  vacation: Vacation
  mitreisende: Mitreisender[]
  campingplaetze: Campingplatz[]
  stays?: VacationCampingStay[]
}

/** Sortiert Aufenthalte nach Startdatum; undatierte ans Ende. */
function sortStays(stays: StayDraft[]): StayDraft[] {
  return [...stays].sort((a, b) => {
    if (!a.startDatum && !b.startDatum) return 0
    if (!a.startDatum) return 1
    if (!b.startDatum) return -1
    return a.startDatum.localeCompare(b.startDatum)
  })
}

/**
 * FLIP-Animation: verschiebt umsortierte Listenzeilen dezent von ihrer alten an die neue Position.
 * Liefert eine ref-Callback, mit der jede Zeile (per stabilem Key) registriert wird.
 */
function useFlipReorder() {
  const elements = useRef(new Map<string, HTMLElement>())
  const positions = useRef(new Map<string, number>())

  const register = useCallback((key: string, el: HTMLElement | null) => {
    if (el) elements.current.set(key, el)
    else elements.current.delete(key)
  }, [])

  useEffect(() => {
    const next = new Map<string, number>()
    elements.current.forEach((el, key) => {
      next.set(key, el.getBoundingClientRect().top)
    })
    next.forEach((top, key) => {
      const old = positions.current.get(key)
      if (old != null && Math.abs(old - top) > 1) {
        const el = elements.current.get(key)
        el?.animate?.(
          [
            { transform: `translateY(${old - top}px)` },
            { transform: 'translateY(0px)' },
          ],
          { duration: 220, easing: 'cubic-bezier(0.2, 0, 0, 1)' }
        )
      }
    })
    positions.current = next
  })

  return register
}

/**
 * Vorbelegung für einen neu hinzugefügten Aufenthalt:
 * im Anschluss an den spätesten datierten Aufenthalt (1 Nacht), sonst der Seed-Zeitraum.
 */
function computeDefaultStayDates(
  stays: StayDraft[],
  seedStart: string,
  seedEnd: string
): { startDatum: string; endDatum: string } {
  const datedEnds = stays
    .map((s) => s.endDatum)
    .filter((d): d is string => Boolean(d))
    .sort((a, b) => a.localeCompare(b))
  const lastEnd = datedEnds[datedEnds.length - 1]
  if (lastEnd) {
    const start = lastEnd
    const end = format(addDays(new Date(start), 1), 'yyyy-MM-dd')
    return { startDatum: start, endDatum: end }
  }
  if (seedStart) {
    return { startDatum: seedStart, endDatum: seedEnd || seedStart }
  }
  const today = format(new Date(), 'yyyy-MM-dd')
  return { startDatum: today, endDatum: format(addDays(new Date(), 1), 'yyyy-MM-dd') }
}

type VacationFormState = {
  titel: string
  startdatum: string
  abfahrtdatum: string
  enddatum: string
  reiseziel_name: string
  reiseziel_adresse: string
  land_region: string
  packliste_default_ansicht: 'packliste' | 'alles'
}

const emptyVacationForm = (): VacationFormState => ({
  titel: '',
  startdatum: '',
  abfahrtdatum: '',
  enddatum: '',
  reiseziel_name: '',
  reiseziel_adresse: '',
  land_region: '',
  packliste_default_ansicht: 'packliste',
})

/** Bereiche des Dialogs; Stationen tragen ihren Schlüssel (`station:<key>`). */
const station = (key: string) => `station:${key}`

const KEINE_FAHRZEUGE: FahrzeugAuswahl = { transportIds: [], sitz: {}, namen: [], geaendert: false }

const datumKurz = (ymd: string, muster = 'EEEEEE, dd.MM.') =>
  format(new Date(ymd), muster, { locale: dateFnsLocale() })

type Stand = {
  form: VacationFormState
  stays: StayDraft[]
  buchungen: Record<string, StayBookingFields>
  mitreisendeIds: string[]
}

function formAusUrlaub(vacation: Vacation): VacationFormState {
  return {
    titel: vacation.titel,
    startdatum: vacation.startdatum,
    abfahrtdatum: vacation.abfahrtdatum || '',
    enddatum: vacation.enddatum,
    reiseziel_name: vacation.reiseziel_name,
    reiseziel_adresse: vacation.reiseziel_adresse || '',
    land_region: vacation.land_region || '',
    packliste_default_ansicht: vacation.packliste_default_ansicht === 'alles' ? 'alles' : 'packliste',
  }
}

async function sende<T>(url: string, method: 'POST' | 'PUT', body: unknown): Promise<ApiResponse<T>> {
  const res = await fetch(url, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  return (await res.json()) as ApiResponse<T>
}

/** Fehler beim Speichern mit einer Meldung, die direkt angezeigt werden kann. */
class SpeicherFehler extends Error {}

/**
 * Urlaub anlegen und bearbeiten: Übersicht mit Zeitleiste, je Station und Thema ein Bereich (#572).
 * Alles wird gemeinsam gespeichert; bis dahin ändert sich auf dem Server nichts.
 */
export function VacationEditModal({
  open,
  onOpenChange,
  vacationId = null,
  onSaved,
}: VacationEditModalProps) {
  const t = useTranslations('urlaube.form')
  const tStatus = useTranslations('buchung.status')
  const tm = useTranslations('urlaube.mitreisende')
  const tf = useTranslations('urlaube.transport')
  const tc = useTranslations('common')
  const neu = !vacationId

  const { data: campingplaetze, setData: setCampingplaetze } = useCampingplaetzeQuery()
  const { data: alleMitreisende, isSuccess: mitreisendeGeladen, isLoading: mitreisendeLaden } = useMitreisendeQuery()

  const [aktiv, setAktiv] = useState<string | null>(null)
  const [laedt, setLaedt] = useState(true)
  const [speichert, setSpeichert] = useState(false)
  const [form, setForm] = useState<VacationFormState>(emptyVacationForm)
  const [stays, setStays] = useState<StayDraft[]>([])
  const [buchungen, setBuchungen] = useState<Record<string, StayBookingFields>>({})
  const [mitreisendeIds, setMitreisendeIds] = useState<string[]>([])
  const [fahrzeuge, setFahrzeuge] = useState<FahrzeugAuswahl>(KEINE_FAHRZEUGE)
  const [campingSearchOpen, setCampingSearchOpen] = useState(false)
  const [campingCreateOpen, setCampingCreateOpen] = useState(false)
  /** Zuletzt gespeicherter Stand – nur Abweichungen davon werden geschickt */
  const gespeichertRef = useRef<Stand | null>(null)
  /** Beim Anlegen schon erstellt, aber ein Folgeschritt schlug fehl: beim nächsten Versuch weiterschreiben */
  const angelegtRef = useRef<string | null>(null)
  const standardGesetztRef = useRef(false)
  /** Nur aus dem Cache geladen: Stationen fehlen, vollständiges Speichern würde sie löschen */
  const ohneStationenRef = useRef(false)
  const registerStayRow = useFlipReorder()
  const onOpenChangeRef = useRef(onOpenChange)
  onOpenChangeRef.current = onOpenChange

  const uebernimm = useCallback((stand: Stand) => {
    gespeichertRef.current = stand
    setForm(stand.form)
    setStays(stand.stays)
    setBuchungen(stand.buchungen)
    setMitreisendeIds(stand.mitreisendeIds)
  }, [])

  useEffect(() => {
    if (!open) return
    let abgebrochen = false
    setAktiv(vacationId ? null : 'titel')
    setFahrzeuge(KEINE_FAHRZEUGE)
    angelegtRef.current = null
    standardGesetztRef.current = false
    ohneStationenRef.current = false
    uebernimm({ form: emptyVacationForm(), stays: [], buchungen: {}, mitreisendeIds: [] })
    if (!vacationId) {
      setLaedt(false)
      return
    }

    setLaedt(true)
    const lade = async () => {
      try {
        const res = await fetch(`/api/vacations/${vacationId}`)
        const data = (await res.json()) as ApiResponse<VacationEditResponse>
        if (abgebrochen) return
        if (!data.success || !data.data) {
          toast.error(apiFehlertext(data) ?? t('ladenFehlgeschlagen'))
          onOpenChangeRef.current(false)
          return
        }
        const { vacation, mitreisende, stays: apiStays, campingplaetze: plaetze } = data.data
        const drafts: StayDraft[] = apiStays?.length
          ? apiStays.map((s) => ({
              key: s.id,
              campingplatzId: s.campingplatz_id,
              startDatum: s.start_datum ?? '',
              endDatum: s.end_datum ?? '',
            }))
          : (plaetze ?? []).map((c) => ({
              key: crypto.randomUUID(),
              campingplatzId: c.id,
              startDatum: '',
              endDatum: '',
            }))
        uebernimm({
          form: formAusUrlaub(vacation),
          stays: drafts,
          buchungen: Object.fromEntries((apiStays ?? []).map((s) => [s.id, buchungAusAufenthalt(s)])),
          mitreisendeIds: (mitreisende ?? []).map((m) => m.id),
        })
      } catch (error) {
        console.error('Failed to fetch vacation details:', error)
        // Offline bleiben Fahrzeuge und Sitzplätze änderbar – dafür reicht der Cache
        const [urlaube, personen] = await Promise.all([
          getCachedVacations(),
          getCachedVacationMitreisende(vacationId),
        ])
        const vacation = urlaube.find((v) => v.id === vacationId)
        if (abgebrochen) return
        if (!vacation) {
          toast.error(t('ladenFehlgeschlagen'))
          onOpenChangeRef.current(false)
          return
        }
        ohneStationenRef.current = true
        uebernimm({
          form: formAusUrlaub(vacation),
          stays: [],
          buchungen: {},
          mitreisendeIds: personen.map((m) => m.id),
        })
      } finally {
        if (!abgebrochen) setLaedt(false)
      }
    }
    void lade()
    return () => {
      abgebrochen = true
    }
  }, [open, vacationId, t, uebernimm])

  // Neuer Urlaub: Standard-Mitreisende vorauswählen, sobald die Stammdaten da sind
  useEffect(() => {
    if (!open || vacationId || !mitreisendeGeladen || standardGesetztRef.current) return
    standardGesetztRef.current = true
    setMitreisendeIds(alleMitreisende.filter((m) => m.urlaub_standard_mitnehmen).map((m) => m.id))
  }, [open, vacationId, mitreisendeGeladen, alleMitreisende])

  const campingplatzById = useMemo(() => new Map(campingplaetze.map((c) => [c.id, c])), [campingplaetze])
  const sortedStays = useMemo(() => sortStays(stays), [stays])
  const etappen = useMemo(() => berechneEtappen(sortedStays), [sortedStays])
  const stationsNamen = useMemo(
    () => new Map(stays.map((s) => [s.key, campingplatzById.get(s.campingplatzId)?.name ?? t('unbekannterPlatz')])),
    [stays, campingplatzById, t]
  )
  const mitreisende = useMemo(
    () => alleMitreisende.filter((m) => mitreisendeIds.includes(m.id)),
    [alleMitreisende, mitreisendeIds]
  )

  // Datierte Stationen bestimmen den Reisezeitraum, sonst gilt das eingegebene Reisedatum
  const start = etappen.start || form.startdatum
  const ende = etappen.ende || form.enddatum
  const naechte = etappen.start ? etappen.naechte : berechneEtappen([{ key: '', startDatum: start, endDatum: ende }]).naechte
  const zeitraum =
    start && ende ? `${datumKurz(start)} – ${datumKurz(ende, 'EEEEEE, dd.MM.yyyy')}, ${t('naechte', { count: naechte })}` : null

  const sichtbar = aktiv ?? 'titel'
  const offeneStation = sortedStays.find((s) => station(s.key) === sichtbar)

  const setzeStay = (key: string, patch: Partial<StayDraft>) =>
    setStays((prev) => prev.map((s) => (s.key === key ? { ...s, ...patch } : s)))

  const handleAddCamping = (campingplatzId: string) => {
    const key = crypto.randomUUID()
    setStays((prev) => [
      ...prev,
      { key, campingplatzId, ...computeDefaultStayDates(prev, form.startdatum, form.enddatum) },
    ])
    setAktiv(station(key))
  }

  const { melde, leere, feld, meldung } = useFeldFehler<'titel' | 'zeitraum'>()

  const schliesse = () => onOpenChange(false)

  /** Offline geht nur, was die Warteschlange kennt: Fahrzeuge und Sitzplätze. */
  const speichereOffline = async (urlaubId: string, sonstGeaendert: boolean) => {
    if (sonstGeaendert) {
      toast.error(t('offlineNurFahrzeuge'))
      return
    }
    if (fahrzeuge.geaendert) {
      const { transportIds, sitz } = fahrzeuge
      await cacheVacationTransports(urlaubId, transportIds, sitz)
      await enqueueSync('vacation-transports', 'put', urlaubId, {
        vacationId: urlaubId,
        transportIds,
        sitzTransportByMitreisender: sitz,
      })
      meldeOffline(t('offlineGespeichert'))
    }
    schliesse()
  }

  const speichereAlles = async () => {
    const urlaubId = vacationId ?? angelegtRef.current
    const distinctIds = [...new Set(sortedStays.map((s) => s.campingplatzId))]
    const alt = gespeichertRef.current

    const urlaub = await sende<Vacation>('/api/vacations', urlaubId ? 'PUT' : 'POST', {
      ...form,
      startdatum: start,
      enddatum: ende,
      reiseziel_name: deriveReisezielName(form.reiseziel_name, distinctIds, campingplaetze),
      ...(urlaubId ? { id: urlaubId } : {}),
    })
    if (!urlaub.success || !urlaub.data) throw new SpeicherFehler(apiFehlertext(urlaub) ?? t('speichernFehlgeschlagen'))
    let vacation = urlaub.data
    if (!vacationId) angelegtRef.current = vacation.id

    const plaetze = await sende<{ vacation?: Vacation | null }>('/api/vacations/campingplaetze', 'PUT', {
      urlaubId: vacation.id,
      stays: sortedStays.map((s) => ({
        id: s.key,
        campingplatzId: s.campingplatzId,
        startDatum: s.startDatum || null,
        endDatum: s.endDatum || null,
      })),
    })
    if (!plaetze.success) throw new SpeicherFehler(apiFehlertext(plaetze) ?? t('stationenFehlgeschlagen'))
    // Der Server leitet Start und Ende aus den Stationen ab
    if (plaetze.data?.vacation) vacation = plaetze.data.vacation

    await speichereBuchungen(vacation.id, alt)

    const personenGeaendert =
      [...mitreisendeIds].sort().join() !== [...(alt?.mitreisendeIds ?? [])].sort().join()
    if (personenGeaendert) {
      const res = await sende('/api/mitreisende', 'PUT', {
        vacationId: vacation.id,
        mitreisendeIds,
        // Ohne Angabe behält der Server die Sitzplätze – leer heißt hier: nicht geladen
        ...(Object.keys(fahrzeuge.sitz).length > 0 ? { sitzTransportByMitreisender: fahrzeuge.sitz } : {}),
      })
      if (!res.success) throw new SpeicherFehler(apiFehlertext(res) ?? t('mitreisendeFehlgeschlagen'))
    }
    if (fahrzeuge.geaendert) {
      const { transportIds, sitz } = fahrzeuge
      const res = await sende('/api/vacations/transports', 'PUT', {
        vacationId: vacation.id,
        transportIds,
        sitzTransportByMitreisender: sitz,
      })
      if (!res.success) throw new SpeicherFehler(apiFehlertext(res) ?? t('fahrzeugeFehlgeschlagen'))
      await cacheVacationTransports(vacation.id, transportIds, sitz)
    }

    onSaved?.({
      vacation,
      campingplaetze: distinctIds
        .map((id) => campingplatzById.get(id))
        .filter((c): c is Campingplatz => Boolean(c)),
      isNew: neu,
    })
    schliesse()
  }

  /** Geänderte Buchungen speichern. Neue Stationen bekommen ihre ID erst vom Server. */
  const speichereBuchungen = async (urlaubId: string, alt: Stand | null) => {
    const leer = JSON.stringify(buchungAusAufenthalt())
    const geaendert = sortedStays.filter((s) => {
      const jetzt = buchungen[s.key]
      return jetzt && JSON.stringify(jetzt) !== (alt?.buchungen[s.key] ? JSON.stringify(alt.buchungen[s.key]) : leer)
    })
    if (geaendert.length === 0) return

    const bekannt = new Set((alt?.stays ?? []).map((s) => s.key))
    let aufServer: VacationCampingStay[] = []
    if (geaendert.some((s) => !bekannt.has(s.key))) {
      const res = await fetch(`/api/vacations/${urlaubId}`)
      const data = (await res.json()) as ApiResponse<VacationEditResponse>
      aufServer = (data.data?.stays ?? []).filter((s) => !bekannt.has(s.id))
    }
    for (const s of geaendert) {
      let id: string | undefined = s.key
      if (!bekannt.has(s.key)) {
        const i = aufServer.findIndex(
          (a) =>
            a.campingplatz_id === s.campingplatzId &&
            (a.start_datum ?? '') === s.startDatum &&
            (a.end_datum ?? '') === s.endDatum
        )
        id = i >= 0 ? aufServer.splice(i, 1)[0]?.id : undefined
      }
      const buchung = buchungen[s.key]
      const ergebnis = id && buchung ? await speichereBuchung(id, buchung) : { fehler: null }
      if (ergebnis) {
        setAktiv(station(s.key))
        throw new SpeicherFehler(ergebnis.fehler ?? t('buchungFehlgeschlagen'))
      }
    }
  }

  const handleSave = async () => {
    if (!form.titel.trim()) {
      setAktiv('titel')
      melde({ titel: t('titelFehlt') })
      return
    }
    if (!start || !ende) {
      setAktiv('titel')
      melde({ zeitraum: t('zeitraumFehlt') })
      return
    }
    setSpeichert(true)
    try {
      if (vacationId && (isOffline() || ohneStationenRef.current)) {
        const jetzt: Stand = { form, stays, buchungen, mitreisendeIds }
        await speichereOffline(vacationId, JSON.stringify(jetzt) !== JSON.stringify(gespeichertRef.current))
        return
      }
      await speichereAlles()
    } catch (error) {
      if (!(error instanceof SpeicherFehler)) console.error('Failed to save vacation:', error)
      toast.error(error instanceof SpeicherFehler ? error.message : t('speichernFehlgeschlagen'))
    } finally {
      setSpeichert(false)
    }
  }

  const buchungKurz = (key: string) => {
    const b = buchungen[key]
    if (!b) return null
    const rest = berechneRestzahlung(b)
    return [
      b.buchungsstatus && tStatus(b.buchungsstatus),
      rest.offen && rest.betrag !== null && t('nochOffen', { betrag: formatBookingMoney(rest.betrag, b.waehrung) ?? '' }),
    ]
      .filter(Boolean)
      .join(', ')
  }

  const themen = [
    {
      id: 'mitreisende',
      titel: tm('titel'),
      icon: Users,
      wert: mitreisende.map((m) => m.name).join(', ') || t('niemand'),
    },
    { id: 'fahrzeuge', titel: tf('titel'), icon: Car, wert:
        fahrzeuge.namen.join(', ') ||
        // Bis zur ersten Meldung ist die Auswahl noch nicht geladen
        (fahrzeuge === KEINE_FAHRZEUGE && !neu ? tc('pageLoading') : t('keineFahrzeuge')) },
    {
      id: 'packliste',
      titel: t('packliste'),
      icon: ListChecks,
      wert: form.packliste_default_ansicht === 'alles' ? t('mitDauerausstattung') : t('ohneDauerausstattung'),
    },
  ]

  const bereichTitel = offeneStation
    ? (stationsNamen.get(offeneStation.key) ?? '')
    : (themen.find((b) => b.id === sichtbar)?.titel ?? t('titelUndZeitraum'))

  const uebersicht = laedt ? (
    <div className="p-3">
      <ZeilenSkeleton rows={5} label={tc('pageLoading')} />
    </div>
  ) : (
    <div className="space-y-1">
      <BereichsZeile
        icon={CalendarDays}
        titel={form.titel.trim() || t('titelUndZeitraum')}
        wert={zeitraum ?? t('zeitraumOffen')}
        gewaehlt={sichtbar === 'titel'}
        onClick={() => setAktiv('titel')}
      />
      <div className="px-3 pb-2 empty:hidden">
        <NaechteBalken
          etappen={etappen}
          namen={stationsNamen}
          gewaehlt={offeneStation?.key ?? null}
          onStation={(key) => setAktiv(station(key))}
        />
      </div>
      <ol className="space-y-0.5">
        {sortedStays.map((s, i) => {
          const hinweis = etappen.hinweise.get(s.key)
          const gewaehlt = offeneStation?.key === s.key
          return (
            <li key={s.key} ref={(el) => registerStayRow(s.key, el)} className="relative">
              {hinweis && (
                <p className="mx-3 my-1 flex items-center gap-2 rounded-md bg-brand-orange/10 px-3 py-2 text-sm text-accent-orange">
                  <TriangleAlert className="h-4 w-4 shrink-0" aria-hidden />
                  {hinweis.art === 'luecke' ? t('luecke', { count: hinweis.naechte }) : t('ueberlappungKurz')}
                </p>
              )}
              <BereichsZeile
                marke={
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-semibold tabular-nums text-white ring-1 ring-white/50">
                    {i + 1}
                  </span>
                }
                titel={stationsNamen.get(s.key) ?? ''}
                wert={
                  <>
                    {s.startDatum && s.endDatum
                      ? `${datumKurz(s.startDatum)} – ${datumKurz(s.endDatum)}`
                      : t('zeitraumOffen')}
                    {buchungKurz(s.key) && <span className="block">{buchungKurz(s.key)}</span>}
                  </>
                }
                gewaehlt={gewaehlt}
                onClick={() => setAktiv(station(s.key))}
              />
            </li>
          )
        })}
      </ol>
      <div className="px-3 pb-3 pt-1">
        <Button type="button" variant="outline" className="h-11" onClick={() => setCampingSearchOpen(true)}>
          <Plus className="mr-1.5 h-4 w-4" />
          {t('campingplatzHinzufuegen')}
        </Button>
      </div>
      <div className="space-y-1 border-t border-subtle pt-2">
        {themen.map((b) => (
          <BereichsZeile
            key={b.id}
            icon={b.icon}
            titel={b.titel}
            wert={b.wert}
            gewaehlt={sichtbar === b.id}
            onClick={() => setAktiv(b.id)}
          />
        ))}
      </div>
    </div>
  )

  const titelBereich = (
    <div className="space-y-5">
      <div className="space-y-1.5">
        <Label htmlFor="titel">{t('titel')}</Label>
        <Input
          id="titel"
          {...feld('titel')}
          placeholder={t('titelPlaceholder')}
          value={form.titel}
          onChange={(e) => setForm({ ...form, titel: e.target.value })}
        />
        <FeldFehler {...meldung('titel')} />
      </div>
      {etappen.start ? (
        <div className="space-y-1.5">
          <div className="text-sm font-medium">{t('reisezeitraum')}</div>
          <div className="rounded-lg bg-brand-muted px-3.5 py-3">
            <p className="text-sm font-semibold">{zeitraum}</p>
            <p className="text-sm text-muted-foreground">{t('reisezeitraumAuto')}</p>
          </div>
        </div>
      ) : (
        <div className="space-y-1.5">
          <Label>{t('reisedatum')}</Label>
          <StayDateRangePicker
            startDatum={form.startdatum}
            endDatum={form.enddatum}
            onChange={(startdatum, enddatum) => {
              leere('zeitraum')
              setForm({ ...form, startdatum, enddatum })
            }}
            feld={feld('zeitraum')}
            dialogTitle={t('reisedatumWaehlen')}
            emptyLabel={t('startEndWaehlen')}
            size="default"
          />
          <FeldFehler {...meldung('zeitraum')} />
        </div>
      )}
      <div className="space-y-1.5">
        <Label>{t('reisebeginn')}</Label>
        <div className="flex items-center gap-2">
          <div className="min-w-0 flex-1">
            <CalendarDatePicker
              value={form.abfahrtdatum}
              onChange={(abfahrtdatum) => setForm({ ...form, abfahrtdatum })}
              placeholder={t('reisebeginnWaehlen')}
              dialogTitle={t('reisebeginn')}
            />
          </div>
          {form.abfahrtdatum && (
            <Button type="button" variant="ghost" onClick={() => setForm({ ...form, abfahrtdatum: '' })}>
              {tc('remove')}
            </Button>
          )}
        </div>
        <p className="text-sm text-muted-foreground">{t('reisebeginnHinweis')}</p>
      </div>
    </div>
  )

  return (
    <>
      <BereichsDialog
        open={open}
        onOpenChange={onOpenChange}
        title={neu ? t('neuTitel') : t('bearbeitenTitel')}
        titelImBereich={bereichTitel}
        bereichTitel={bereichTitel}
        aktiv={aktiv}
        onAktivChange={setAktiv}
        uebersicht={uebersicht}
        fuss={
          <div className="flex gap-2">
            <Button type="button" variant="outline" className="h-11" onClick={schliesse} disabled={speichert}>
              {tc('cancel')}
            </Button>
            <Button
              type="button"
              className="h-11 flex-1"
              onClick={() => void handleSave()}
              disabled={speichert || laedt || mitreisendeLaden}
            >
              {speichert ? tc('saving') : neu ? t('erstellen') : tc('save')}
            </Button>
          </div>
        }
        fussImBereich={
          <Button type="button" className="h-11 w-full" onClick={() => setAktiv(null)}>
            {t('fertig')}
          </Button>
        }
      >
        {laedt || mitreisendeLaden ? (
          // Die Fahrzeugauswahl richtet sich nach den Haushalten – deshalb erst mit den Mitreisenden
          <ZeilenSkeleton rows={4} label={tc('pageLoading')} />
        ) : (
          <>
            {sichtbar === 'titel' && titelBereich}
            {offeneStation && (
              <StationBereich
                key={offeneStation.key}
                stay={offeneStation}
                campingplatz={campingplatzById.get(offeneStation.campingplatzId)}
                hinweis={etappen.hinweise.get(offeneStation.key)}
                buchung={buchungen[offeneStation.key] ?? buchungAusAufenthalt()}
                gespeichert={!!gespeichertRef.current?.stays.some((s) => s.key === offeneStation.key)}
                onDatum={(startDatum, endDatum) => setzeStay(offeneStation.key, { startDatum, endDatum })}
                onBuchung={(b) => setBuchungen((prev) => ({ ...prev, [offeneStation.key]: b }))}
                onEntfernen={() => {
                  setStays((prev) => prev.filter((s) => s.key !== offeneStation.key))
                  setAktiv(null)
                }}
              />
            )}
            {sichtbar === 'mitreisende' && (
              <MitreisendeAuswahl
                alle={alleMitreisende}
                gewaehlt={mitreisendeIds}
                onChange={setMitreisendeIds}
                neu={neu}
              />
            )}
            {/* Bleibt eingehängt: lädt die Fahrzeuge und reagiert auf geänderte Mitreisende */}
            <div hidden={sichtbar !== 'fahrzeuge'}>
              <UrlaubTransportManager
                key={vacationId ?? 'neu'}
                vacationId={vacationId}
                startdatum={start || format(new Date(), 'yyyy-MM-dd')}
                abfahrtdatum={form.abfahrtdatum}
                mitreisende={mitreisende}
                onAuswahlChange={setFahrzeuge}
              />
            </div>
            {sichtbar === 'packliste' && (
              <div className="space-y-2">
                <SegmentZeile
                  label={t('dauerausstattung')}
                  optionen={[
                    { value: 'packliste', label: t('ausblenden') },
                    { value: 'alles', label: t('anzeigen') },
                  ]}
                  wert={form.packliste_default_ansicht}
                  onWertChange={(packliste_default_ansicht) => setForm({ ...form, packliste_default_ansicht })}
                />
                <p className="text-sm text-muted-foreground">{t('dauerausstattungHinweis')}</p>
              </div>
            )}
          </>
        )}
      </BereichsDialog>

      <Dialog open={campingSearchOpen} onOpenChange={setCampingSearchOpen}>
        <DialogContent className="p-0 max-w-lg">
          <DialogHeader className="px-4 pt-4 pb-2">
            <DialogTitle>{t('campingplatzAuswaehlen')}</DialogTitle>
          </DialogHeader>
          <Command>
            <CommandInput placeholder={t('campingplatzSuche')} />
            <CommandList>
              <CommandEmpty>{t('keineGefunden')}</CommandEmpty>
              <CommandGroup heading={t('campingplaetze')}>
                {campingplaetze
                  .filter((c) => !c.is_archived)
                  .sort((a, b) => compareText(a.name, b.name))
                  .map((c) => (
                    <CommandItem
                      key={c.id}
                      value={`${c.name} ${c.ort} ${c.bundesland ?? ''} ${c.land}`}
                      onSelect={() => {
                        handleAddCamping(c.id)
                        setCampingSearchOpen(false)
                      }}
                    >
                      <div className="flex flex-col">
                        <span className="font-medium text-sm">{c.name}</span>
                        <span className="text-xs text-muted-foreground">
                          {`${c.ort}, ${formatLand(c.land)}`}
                          {c.bundesland && ` (${c.bundesland})`}
                        </span>
                      </div>
                    </CommandItem>
                  ))}
              </CommandGroup>
            </CommandList>
          </Command>
          <div className="border-t border-subtle px-4 py-3">
            <Button
              type="button"
              variant="outline"
              className="w-full justify-center gap-2"
              onClick={() => {
                setCampingSearchOpen(false)
                setCampingCreateOpen(true)
              }}
            >
              <Plus className="h-4 w-4" />
              <span>{t('neuerCampingplatz')}</span>
            </Button>
          </div>
        </DialogContent>
      </Dialog>
      <CampingplatzEditModal
        open={campingCreateOpen}
        onOpenChange={setCampingCreateOpen}
        initialCampingplatz={null}
        onSaved={(saved) => {
          setCampingplaetze((prev) => (prev.some((c) => c.id === saved.id) ? prev : [...prev, saved]))
          handleAddCamping(saved.id)
          setCampingCreateOpen(false)
        }}
      />
    </>
  )
}
