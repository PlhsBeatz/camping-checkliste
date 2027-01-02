'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { BellRing, CalendarCheck, ChevronDown, Hourglass, Link2, Repeat } from 'lucide-react'
import { Aufklappen } from '@/components/aufklappen'
import { AuswahlListe, HakenZeile, SegmentZeile } from '@/components/auswahl-felder'
import { Button } from '@/components/ui/button'
import { CalendarDatePicker } from '@/components/ui/calendar-date-picker'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import type { Category, EquipmentItem, MainCategory, TransportVehicle } from '@/lib/db/types'
import { endOfCalendarMonth, type FaelligkeitIntervallEinheit } from '@/lib/faelligkeit-status'
import { terminAusFormular, type TerminFormular } from '@/lib/wartung-formular'
import { cn } from '@/lib/utils'
import { FaelligkeitZuordnungDialog, useFaelligkeitZuordnungLabel } from './faelligkeit-zuordnung-dialog'
import { monatsName, tagMonatJahr, useDauer } from './termin-format'

const VORLAUF_TAGE = [7, 14, 30, 60, 90]
const JAHRE_WIEDERKEHREND = ['1', '2', '5'] as const
const JAHRE_HALTBAR = ['6', '10'] as const

export interface FormularStammdaten {
  equipment: EquipmentItem[]
  categories: Category[]
  mainCategories: MainCategory[]
  transports: TransportVehicle[]
}

/** Fragen zu einem Termin – gleich beim Anlegen und beim Bearbeiten */
export function TerminFormularFelder({
  form,
  onChange,
  heute,
  stammdaten,
  nurDatum = false,
}: {
  form: TerminFormular
  onChange: (teil: Partial<TerminFormular>) => void
  heute: string
  stammdaten: FormularStammdaten
  /** Aus einem Vorschlag: nur das Datum fragen, der Rest ist vorbelegt und klappt auf */
  nurDatum?: boolean
}) {
  const t = useTranslations('wartung.form')
  const tWartung = useTranslations('wartung')
  const tCommon = useTranslations('common')
  const dauer = useDauer()
  const zuordnungLabel = useFaelligkeitZuordnungLabel()
  const [zuordnungOffen, setZuordnungOffen] = useState(false)
  const [mehrOffen, setMehrOffen] = useState(false)
  const [eigenerAbstand, setEigenerAbstand] = useState(false)

  const zuordnung = zuordnungLabel(form.equipment_id, form.transport_id, stammdaten.equipment, stammdaten.transports)
  const { naechster } = terminAusFormular(form)
  const altert = form.typ === 'alter_anzeige'
  const schnellwahl: readonly string[] = altert ? JAHRE_HALTBAR : JAHRE_WIEDERKEHREND
  const abstand =
    altert && form.mit_ablauf
      ? 'ablauf'
      : !eigenerAbstand && form.einheit === 'jahre' && schnellwahl.includes(form.wert)
        ? form.wert
        : 'anders'
  const zumMonatsende = form.rhythmus === 'monatsende' && form.einheit !== 'tage'

  const waehleAbstand = (wert: string) => {
    setEigenerAbstand(wert === 'anders')
    if (wert === 'ablauf') onChange({ mit_ablauf: true })
    else if (wert === 'anders') onChange({ mit_ablauf: false })
    else onChange({ mit_ablauf: false, wert, einheit: 'jahre' })
  }

  const wasUndWieOft = (
    <>
      <div className="space-y-2">
        <Label htmlFor="wartung-name">{t('name')}</Label>
        <Input id="wartung-name" value={form.name} onChange={(e) => onChange({ name: e.target.value })} />
      </div>

      <div className="space-y-2">
        <Label>{t('gehoertZu')}</Label>
        <div className="flex items-center justify-between gap-2 rounded-lg border border-border px-3 py-1.5">
          <span className={zuordnung ? 'min-w-0 truncate text-sm' : 'text-sm text-muted-foreground'}>
            {zuordnung ?? t('keineZuordnung')}
          </span>
          <Button type="button" variant="ghost" className="h-10 shrink-0" onClick={() => setZuordnungOffen(true)}>
            <Link2 className="mr-1.5 h-4 w-4" aria-hidden />
            {t(zuordnung ? 'aendern' : 'zuordnen')}
          </Button>
        </div>
      </div>

      <AuswahlListe
        label={t('worum')}
        optionen={[
          { value: 'intervall' as const, label: tWartung('typ.intervall'), beschreibung: t('typText.intervall'), icon: Repeat },
          { value: 'festes_datum' as const, label: tWartung('typ.festes_datum'), beschreibung: t('typText.festes_datum'), icon: CalendarCheck },
          { value: 'alter_anzeige' as const, label: tWartung('typ.alter_anzeige'), beschreibung: t('typText.alter_anzeige'), icon: Hourglass },
        ]}
        wert={form.typ}
        onWertChange={(typ) => {
          setEigenerAbstand(false)
          onChange({ typ, ...(form.wert ? {} : { wert: typ === 'alter_anzeige' ? '10' : '2', einheit: 'jahre' }) })
        }}
      />

      {form.typ !== 'festes_datum' && (
        <div className="space-y-2">
          <SegmentZeile
            label={t(altert ? 'wieLange' : 'wieOft')}
            optionen={[
              ...(altert ? JAHRE_HALTBAR : JAHRE_WIEDERKEHREND).map((j) => ({ value: j as string, label: t(`abstand.${j}`) })),
              { value: 'anders', label: t('andererAbstand') },
              ...(altert ? [{ value: 'ablauf', label: t('ablaufdatum') }] : []),
            ]}
            wert={abstand}
            onWertChange={waehleAbstand}
          />
          {abstand === 'anders' && (
            <div className="flex gap-2">
              <Input
                type="number"
                inputMode="numeric"
                min={1}
                max={10_000}
                aria-label={t('abstandZahl')}
                className="w-24"
                value={form.wert}
                onChange={(e) => onChange({ wert: e.target.value })}
              />
              <Select
                value={form.einheit}
                onValueChange={(v) => onChange({ einheit: v as FaelligkeitIntervallEinheit })}
              >
                <SelectTrigger className="w-36" aria-label={t('abstandEinheit')}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(['tage', 'monate', 'jahre'] as const).map((e) => (
                    <SelectItem key={e} value={e}>
                      {tWartung(`einheitName.${e}`)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
          {!altert && form.einheit !== 'tage' && (
            <HakenZeile
              id="wartung-monatsende"
              checked={form.rhythmus === 'monatsende'}
              onCheckedChange={(an) => onChange({ rhythmus: an ? 'monatsende' : 'taggenau' })}
            >
              {t('monatsende')}
            </HakenZeile>
          )}
        </div>
      )}
    </>
  )
  const datum = (
    <>
      {form.typ === 'festes_datum' && (
        <div className="space-y-2">
          <Label>{t('wannFaellig')}</Label>
          <CalendarDatePicker
            value={form.gueltig_bis}
            onChange={(gueltig_bis) => onChange({ gueltig_bis })}
            placeholder={tCommon('pickDate')}
            dialogTitle={t('wannFaellig')}
          />
        </div>
      )}

      {form.typ === 'intervall' && (
        <div className="space-y-2">
          <Label>{t(form.angabe === 'naechster' ? 'wannNaechstes' : 'wannZuletzt')}</Label>
          {form.angabe === 'zuletzt' ? (
            <CalendarDatePicker
              value={form.zuletzt}
              onChange={(zuletzt) => onChange({ zuletzt })}
              maxDate={heute}
              placeholder={tCommon('pickDate')}
              dialogTitle={t('wannZuletzt')}
            />
          ) : zumMonatsende ? (
            <MonatWahl wert={form.naechster} heute={heute} onChange={(naechster) => onChange({ naechster })} />
          ) : (
            <CalendarDatePicker
              value={form.naechster}
              onChange={(naechster) => onChange({ naechster })}
              placeholder={tCommon('pickDate')}
              dialogTitle={t('wannNaechstes')}
            />
          )}
          <Button
            type="button"
            variant="link"
            className="h-10 px-0 text-brand-heading"
            onClick={() => onChange({ angabe: form.angabe === 'zuletzt' ? 'naechster' : 'zuletzt' })}
          >
            {t(form.angabe === 'zuletzt' ? 'weissNicht' : 'dochZuletzt')}
          </Button>
        </div>
      )}

      {altert && (
        <div className="space-y-2">
          <Label>{t(form.mit_ablauf ? 'gueltigBis' : 'bezug')}</Label>
          {form.mit_ablauf ? (
            <CalendarDatePicker
              value={form.gueltig_bis}
              onChange={(gueltig_bis) => onChange({ gueltig_bis })}
              placeholder={tCommon('pickDate')}
              dialogTitle={t('gueltigBis')}
            />
          ) : (
            <CalendarDatePicker
              value={form.bezug}
              onChange={(bezug) => onChange({ bezug })}
              maxDate={heute}
              placeholder={tCommon('pickDate')}
              dialogTitle={t('bezug')}
            />
          )}
        </div>
      )}
    </>
  )
  const erinnerung = (
      <div className="space-y-2">
        <Label>{t('erinnern')}</Label>
        <Select value={String(form.warnung)} onValueChange={(v) => onChange({ warnung: Number(v) })}>
          <SelectTrigger aria-label={t('erinnern')}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {[...new Set([...VORLAUF_TAGE, form.warnung])]
              .sort((a, b) => a - b)
              .map((tage) => (
                <SelectItem key={tage} value={String(tage)}>
                  {t('erinnernVorher', { dauer: dauer(tage) })}
                </SelectItem>
              ))}
          </SelectContent>
        </Select>
      </div>
  )
  const vorschau = (
      <div className="flex items-center gap-3 rounded-lg bg-brand-muted px-4 py-3" aria-live="polite">
        <BellRing className="h-5 w-5 shrink-0" aria-hidden />
        <div className="min-w-0">
          {naechster ? (
            <>
              <p className="font-semibold text-brand-heading">
                {t(form.typ === 'intervall' && naechster >= heute ? 'vorschauAm' : 'vorschauEinmal', {
                  datum: tagMonatJahr(naechster),
                })}
              </p>
              {naechster > heute && (
                <p className="text-sm text-muted-foreground">{t('vorschau', { dauer: dauer(form.warnung) })}</p>
              )}
            </>
          ) : (
            <p className="text-sm">{t('datumFehlt')}</p>
          )}
        </div>
      </div>
  )
  const extras = (
    <>
      <label htmlFor="wartung-sicherheit" className="flex min-h-12 cursor-pointer items-center gap-3">
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold">{t('sicherheitsrelevant')}</span>
          <span className="block text-sm text-muted-foreground">{t('sicherheitText')}</span>
        </span>
        <Switch
          id="wartung-sicherheit"
          aria-label={t('sicherheitsrelevant')}
          checked={form.sicherheitsrelevant}
          onCheckedChange={(sicherheitsrelevant) => onChange({ sicherheitsrelevant })}
        />
      </label>

      <div className="space-y-2">
        <Label htmlFor="wartung-notiz">{t('notizen')}</Label>
        <Textarea
          id="wartung-notiz"
          rows={2}
          value={form.notizen}
          onChange={(e) => onChange({ notizen: e.target.value })}
        />
      </div>
    </>
  )

  return (
    <div className="space-y-5">
      {nurDatum ? (
        <>
          {datum}
          {vorschau}
          <Button
            type="button"
            variant="ghost"
            className="-ml-3 h-11"
            aria-expanded={mehrOffen}
            onClick={() => setMehrOffen((o) => !o)}
          >
            {t('mehr')}
            <ChevronDown
              className={cn('ml-1.5 h-4 w-4 transition-transform', mehrOffen && 'rotate-180')}
              aria-hidden
            />
          </Button>
          <Aufklappen offen={mehrOffen}>
            <div className="space-y-5">
              {wasUndWieOft}
              {erinnerung}
              {extras}
            </div>
          </Aufklappen>
        </>
      ) : (
        <>
          {wasUndWieOft}
          {datum}
          {erinnerung}
          {vorschau}
          {extras}
        </>
      )}

      <FaelligkeitZuordnungDialog
        open={zuordnungOffen}
        onOpenChange={setZuordnungOffen}
        {...stammdaten}
        equipmentId={form.equipment_id}
        transportId={form.transport_id}
        onConfirm={(equipment_id, transport_id) => onChange({ equipment_id, transport_id })}
      />
    </div>
  )
}

/** Monat und Jahr für Termine bis zum Monatsende (TÜV-Plakette) */
function MonatWahl({ wert, heute, onChange }: { wert: string; heute: string; onChange: (ymd: string) => void }) {
  const t = useTranslations('wartung.form')
  const [monat, setMonat] = useState(wert ? Number(wert.slice(5, 7)) : 0)
  const diesesJahr = Number(heute.slice(0, 4))
  const [jahr, setJahr] = useState(wert ? Number(wert.slice(0, 4)) : 0)
  const jahre = [...new Set([...Array.from({ length: 5 }, (_, i) => diesesJahr - 1 + i), ...(jahr ? [jahr] : [])])].sort()

  const setze = (m: number, j: number) => {
    setMonat(m)
    setJahr(j)
    if (m && j) onChange(endOfCalendarMonth(`${j}-${String(m).padStart(2, '0')}-01`))
  }

  return (
    <div className="space-y-2">
      <div className="grid grid-cols-2 gap-2">
        <Select value={monat ? String(monat) : ''} onValueChange={(v) => setze(Number(v), jahr)}>
          <SelectTrigger aria-label={t('monat')}>
            <SelectValue placeholder={t('monat')} />
          </SelectTrigger>
          <SelectContent>
            {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
              <SelectItem key={m} value={String(m)}>
                {monatsName(m)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={jahr ? String(jahr) : ''} onValueChange={(v) => setze(monat, Number(v))}>
          <SelectTrigger aria-label={t('jahr')}>
            <SelectValue placeholder={t('jahr')} />
          </SelectTrigger>
          <SelectContent>
            {jahre.map((j) => (
              <SelectItem key={j} value={String(j)}>
                {j}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <p className="text-sm text-muted-foreground">{t('monatHinweis')}</p>
    </div>
  )
}
