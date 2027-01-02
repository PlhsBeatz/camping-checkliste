'use client'

import { useEffect, useMemo, useState } from 'react'
import { useTranslations } from 'next-intl'
import { ArrowLeft, Check, Info, Pencil, Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { ResponsiveModal } from '@/components/ui/responsive-modal'
import { apiFehlertext } from '@/lib/api-fehlertext'
import type { ApiResponse } from '@/lib/api-types'
import type { TransportVehicle } from '@/lib/db/types'
import type { Faelligkeit, FaelligkeitVorlage } from '@/lib/db/wartung'
import {
  formularAusTermin,
  formularAusVorgabe,
  LEERES_FORMULAR,
  terminAusFormular,
  type TerminFormular,
} from '@/lib/wartung-formular'
import {
  anlegeVorschlaege,
  vorhandenerTermin,
  vorschlaegeFuer,
  type AnlegeVorschlag,
  type VorschlagKey,
} from '@/lib/wartung-vorschlaege'
import { cn } from '@/lib/utils'
import { WARTUNG_DIALOG } from './termin-format'
import { TerminFormularFelder, type FormularStammdaten } from './termin-formular'

export type TerminDialogStart =
  | { art: 'bearbeiten'; termin: Faelligkeit }
  /** Anlegen: aussuchen, gleich mit einem Vorschlag oder für einen Gegenstand */
  | { art: 'neu'; transportId?: string | null; vorschlag?: VorschlagKey; equipmentId?: string; equipmentName?: string }

const GRUPPEN = ['sicherheit', 'fahrzeug', 'ausruestung', 'eigene'] as const

/** Termin anlegen (erst aussuchen, dann Fragen beantworten) oder bearbeiten */
export function TerminDialog({
  start,
  heute,
  fahrzeuge,
  termine,
  vorlagen,
  stammdaten,
  onClose,
  onGespeichert,
  onOeffnen,
}: {
  start: TerminDialogStart | null
  heute: string
  /** Fahrzeuge, für die es Vorschläge gibt */
  fahrzeuge: TransportVehicle[]
  termine: Faelligkeit[]
  vorlagen: FaelligkeitVorlage[]
  stammdaten: FormularStammdaten
  onClose: () => void
  onGespeichert: (name: string) => void
  onOeffnen: (termin: Faelligkeit) => void
}) {
  const t = useTranslations('wartung.form')
  const tAuswahl = useTranslations('wartung.auswahl')
  const tv = useTranslations('wartung.vorschlag')
  const tCommon = useTranslations('common')
  const [form, setForm] = useState<TerminFormular | null>(null)
  const [hinweis, setHinweis] = useState<string | null>(null)
  const [nurDatum, setNurDatum] = useState(false)
  const [fahrzeugId, setFahrzeugId] = useState<string | null>(null)
  const [speichert, setSpeichert] = useState(false)
  const [fehler, setFehler] = useState<string | null>(null)
  /** Ohne Auswahl geöffnet: Dann führt Zurück nicht dorthin */
  const mitAuswahl = start?.art === 'neu' && !start.vorschlag && !start.equipmentId

  const nimmVorschlag = (v: AnlegeVorschlag, transportId: string | null) => {
    setForm({
      ...formularAusVorgabe(v),
      name: v.key ? tv(`${v.key}.name`) : (v.vorlage?.name ?? ''),
      transport_id: transportId,
      notizen: v.vorlage?.notizen ?? '',
    })
    setNurDatum(true)
    setHinweis(v.vorlage?.hinweis || (v.key ? tv(`${v.key}.hinweis`) : null))
    setFehler(null)
  }

  // Nur beim Öffnen füllen: später nachgeladene Stammdaten dürfen Eingaben nicht überschreiben
  useEffect(() => {
    setFehler(null)
    setHinweis(null)
    setNurDatum(false)
    if (!start) return
    if (start.art === 'bearbeiten') {
      setForm(formularAusTermin(start.termin))
      return
    }
    setFahrzeugId(
      start.transportId !== undefined ? start.transportId : (fahrzeuge[0]?.id ?? null)
    )
    if (start.equipmentId) {
      setForm({ ...LEERES_FORMULAR, equipment_id: start.equipmentId, name: start.equipmentName ?? '' })
      return
    }
    const fahrzeug = fahrzeuge.find((f) => f.id === start.transportId)
    const vorschlag = fahrzeug && anlegeVorschlaege(fahrzeug, vorlagen).find((v) => v.key === start.vorschlag)
    if (vorschlag) nimmVorschlag(vorschlag, fahrzeug.id)
    else setForm(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [start])

  const speichern = async () => {
    if (!form || !start) return
    const { daten } = terminAusFormular(form)
    if (!daten.name) {
      setFehler(t('nameRequired'))
      return
    }
    setSpeichert(true)
    setFehler(null)
    try {
      const bearbeiten = start.art === 'bearbeiten'
      const res = await fetch(bearbeiten ? `/api/faelligkeiten/${start.termin.id}` : '/api/faelligkeiten', {
        method: bearbeiten ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(daten),
      })
      const json = (await res.json()) as ApiResponse<Faelligkeit>
      if (!res.ok || !json.success) {
        setFehler(apiFehlertext(json) ?? tCommon('saveFailed'))
        return
      }
      onGespeichert(daten.name)
      onClose()
    } catch {
      setFehler(tCommon('networkError'))
    } finally {
      setSpeichert(false)
    }
  }

  const fahrzeugName = fahrzeuge.find((f) => f.id === form?.transport_id)?.name
  const titel =
    start?.art === 'bearbeiten' ? t('titleEdit') : nurDatum && form ? form.name || t('titleCreate') : t('titleCreate')

  const zurAuswahl = mitAuswahl && form != null
  const zurueck = () => {
    if (!zurAuswahl) return false
    setForm(null)
    setFehler(null)
    return true
  }

  return (
    <ResponsiveModal
      open={start != null}
      onOpenChange={(o) => !o && onClose()}
      title={titel}
      description={nurDatum && form ? fahrzeugName : undefined}
      contentClassName={WARTUNG_DIALOG}
      onZurueck={zurueck}
      zurueckMoeglich={zurAuswahl}
    >
      {form ? (
        <div className="space-y-5">
          {zurAuswahl && (
            <Button variant="ghost" className="-ml-3 h-10" onClick={zurueck}>
              <ArrowLeft className="mr-1.5 h-4 w-4" aria-hidden />
              {tAuswahl('zurueck')}
            </Button>
          )}
          {hinweis && (
            <p className="flex gap-2 rounded-lg bg-muted px-3 py-2.5 text-sm">
              <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
              {hinweis}
            </p>
          )}
          <TerminFormularFelder
            form={form}
            onChange={(teil) => setForm((f) => (f ? { ...f, ...teil } : f))}
            heute={heute}
            stammdaten={stammdaten}
            nurDatum={nurDatum}
          />
          {fehler && <p className="text-sm text-destructive">{fehler}</p>}
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button variant="outline" className="h-11" onClick={onClose}>
              {tCommon('cancel')}
            </Button>
            <Button className="h-11" disabled={speichert} onClick={() => void speichern()}>
              {speichert ? tCommon('saving') : tCommon('save')}
            </Button>
          </div>
        </div>
      ) : (
        <Auswahl
          fahrzeuge={fahrzeuge}
          fahrzeugId={fahrzeugId}
          onFahrzeug={setFahrzeugId}
          termine={termine}
          vorlagen={vorlagen}
          onVorschlag={nimmVorschlag}
          onVorhanden={onOeffnen}
          onEigenes={() => {
            setNurDatum(false)
            setHinweis(null)
            setForm({ ...LEERES_FORMULAR, transport_id: fahrzeugId })
          }}
          titel={tAuswahl('frage')}
        />
      )}
    </ResponsiveModal>
  )
}

function Auswahl({
  fahrzeuge,
  fahrzeugId,
  onFahrzeug,
  termine,
  vorlagen,
  onVorschlag,
  onVorhanden,
  onEigenes,
  titel,
}: {
  fahrzeuge: TransportVehicle[]
  fahrzeugId: string | null
  onFahrzeug: (id: string | null) => void
  termine: Faelligkeit[]
  vorlagen: FaelligkeitVorlage[]
  onVorschlag: (v: AnlegeVorschlag, transportId: string | null) => void
  onVorhanden: (termin: Faelligkeit) => void
  onEigenes: () => void
  titel: string
}) {
  const t = useTranslations('wartung.auswahl')
  const tWartung = useTranslations('wartung')
  const tv = useTranslations('wartung.vorschlag')
  const fahrzeug = fahrzeuge.find((f) => f.id === fahrzeugId) ?? null
  const auswahl = useMemo(() => anlegeVorschlaege(fahrzeug, vorlagen), [fahrzeug, vorlagen])
  const katalog = vorschlaegeFuer(fahrzeug)

  const beschreibung = (v: AnlegeVorschlag) => {
    if (v.typ === 'festes_datum') return t('festesDatum')
    if (!v.intervall_einheit || !v.intervall_wert) return tWartung(`typ.${v.typ}`)
    return v.typ === 'alter_anzeige'
      ? tWartung('detail.haeltEtwa', { dauer: tWartung(`einheit.${v.intervall_einheit}`, { count: v.intervall_wert }) })
      : tWartung('detail.alle', { einheit: v.intervall_einheit, count: v.intervall_wert })
  }

  return (
    <div className="space-y-5">
      <p className="text-base font-semibold text-brand-heading">{titel}</p>
      {fahrzeuge.length > 0 && (
        <div role="group" aria-label={t('fuer')} className="flex flex-wrap gap-2">
          {[...fahrzeuge.map((f) => ({ id: f.id as string | null, name: f.name })), { id: null, name: t('ausruestung') }].map(
            (o) => (
              <Button
                key={o.id ?? ''}
                variant={o.id === (fahrzeug?.id ?? null) ? 'default' : 'outline'}
                aria-pressed={o.id === (fahrzeug?.id ?? null)}
                className="h-11 max-w-full rounded-full"
                onClick={() => onFahrzeug(o.id)}
              >
                <span className="truncate">{o.name}</span>
              </Button>
            )
          )}
        </div>
      )}
      {GRUPPEN.map((gruppe) => {
        const eintraege = auswahl.filter((v) => v.gruppe === gruppe)
        if (eintraege.length === 0) return null
        return (
          <section key={gruppe} className="overflow-hidden rounded-xl border border-subtle">
            <h3 className="bg-muted px-4 py-2 text-sm font-semibold">{t(`gruppe.${gruppe}`)}</h3>
            <ul className="divide-y divide-border">
              {eintraege.map((v) => {
                const eintrag = v.key ? katalog.find((k) => k.key === v.key) : undefined
                const vorhanden = eintrag ? vorhandenerTermin(eintrag, fahrzeug, termine, fahrzeuge) : null
                const Symbol = vorhanden ? Check : Plus
                return (
                  <li key={v.key ?? v.vorlage?.id}>
                    <button
                      type="button"
                      className="flex min-h-14 w-full items-center gap-3 px-4 py-2 text-left transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                      onClick={() => (vorhanden ? onVorhanden(vorhanden) : onVorschlag(v, fahrzeug?.id ?? null))}
                    >
                      <span className="min-w-0 flex-1">
                        <span className={cn('block text-sm font-semibold', vorhanden && 'text-muted-foreground')}>
                          {v.key ? tv(`${v.key}.name`) : v.vorlage?.name}
                        </span>
                        <span className="block text-sm text-muted-foreground">
                          {vorhanden ? t('vorhanden') : beschreibung(v)}
                        </span>
                      </span>
                      <Symbol className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden />
                    </button>
                  </li>
                )
              })}
            </ul>
          </section>
        )
      })}
      <Button variant="outline" className="h-12 w-full" onClick={onEigenes}>
        <Pencil className="mr-1.5 h-4 w-4" aria-hidden />
        {t('eigenes')}
      </Button>
    </div>
  )
}
