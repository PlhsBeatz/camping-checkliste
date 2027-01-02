'use client'

import { apiFehlertext } from '@/lib/api-fehlertext'
import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { Aufklappen } from '@/components/aufklappen'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import type { VacationCampingStay } from '@/lib/db/types'
import {
  BUCHUNGSSTATUS_OPTIONS,
  type Buchungsstatus,
  type StayBookingFields,
} from '@/lib/booking-types'
import { ChevronDown } from 'lucide-react'
import { formatBookingMoney } from '@/lib/booking-format'
import { berechneRestzahlung } from '@/lib/restzahlung'
import { CurrencyInput } from '@/components/currency-input'
import { CalendarDatePicker } from '@/components/ui/calendar-date-picker'
import { toast } from 'sonner'
import { cn } from '@/lib/utils'

/** Buchungsdaten eines Aufenthalts als Formularstand (ohne Aufenthalt: leer). */
export function buchungAusAufenthalt(stay?: VacationCampingStay): StayBookingFields {
  return {
    platznummer: stay?.platznummer ?? '',
    buchungsnummer: stay?.buchungsnummer ?? '',
    buchungsstatus: (stay?.buchungsstatus as Buchungsstatus | null) ?? null,
    checkin_zeit: stay?.checkin_zeit ?? '',
    checkout_zeit: stay?.checkout_zeit ?? '',
    zugangscode: stay?.zugangscode ?? '',
    unterkunftstyp: stay?.unterkunftstyp ?? '',
    preis_gesamt: stay?.preis_gesamt ?? null,
    waehrung: stay?.waehrung ?? 'EUR',
    anzahlung_betrag: stay?.anzahlung_betrag ?? null,
    restzahlung_faellig_am: stay?.restzahlung_faellig_am ?? '',
    buchungsdatum: stay?.buchungsdatum ?? '',
    stornierungsfrist: stay?.stornierungsfrist ?? '',
    kontakt_platz: stay?.kontakt_platz ?? '',
    notizen_buchung: stay?.notizen_buchung ?? '',
  }
}

/** Speichert die Buchungsdaten; Fehlertext oder `null`, wenn alles geklappt hat. */
export async function speichereBuchung(stayId: string, form: StayBookingFields): Promise<{ fehler: string | null } | null> {
  const res = await fetch(`/api/vacations/stays/${stayId}/booking`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      ...form,
      platznummer: form.platznummer || null,
      buchungsnummer: form.buchungsnummer || null,
      checkin_zeit: form.checkin_zeit || null,
      checkout_zeit: form.checkout_zeit || null,
      zugangscode: form.zugangscode || null,
      unterkunftstyp: form.unterkunftstyp || null,
      waehrung: form.waehrung || 'EUR',
      restzahlung_faellig_am: form.restzahlung_faellig_am || null,
      buchungsdatum: form.buchungsdatum || null,
      stornierungsfrist: form.stornierungsfrist || null,
      kontakt_platz: form.kontakt_platz || null,
      notizen_buchung: form.notizen_buchung || null,
    }),
  })
  const data = (await res.json()) as { success?: boolean; error?: string }
  return data.success ? null : { fehler: apiFehlertext(data) ?? null }
}

type FormProps = {
  stay: VacationCampingStay
  /** Nach erfolgreichem Speichern (Rückmeldung an den Nutzer übernimmt der Aufrufer). */
  onSaved?: () => void
  /** Optionaler Abbrechen-Button (z. B. im Modal). */
  onCancel?: () => void
}

/** Formular für die Buchungsdaten eines Aufenthalts (PATCH /api/vacations/stays/:id/booking). */
export function StayBookingForm({ stay, onSaved, onCancel }: FormProps) {
  const t = useTranslations('buchung.form')
  const tc = useTranslations('common')
  const [saving, setSaving] = useState(false)
  const [form, setForm] = useState<StayBookingFields>(() => buchungAusAufenthalt(stay))

  const save = async () => {
    setSaving(true)
    try {
      const ergebnis = await speichereBuchung(stay.id, form)
      if (ergebnis) {
        toast.error(ergebnis.fehler ?? t('speichernFehlgeschlagen'))
        return
      }
      onSaved?.()
    } catch {
      toast.error(t('speichernFehlgeschlagen'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="space-y-3">
      <BuchungsFelder id={stay.id} form={form} onChange={setForm} />
      <div className="flex gap-2">
        {onCancel && (
          <Button type="button" variant="outline" className="flex-1" onClick={onCancel}>
            {tc('cancel')}
          </Button>
        )}
        <Button
          type="button"
          size={onCancel ? 'default' : 'sm'}
          className={onCancel ? 'flex-1' : undefined}
          disabled={saving}
          onClick={() => void save()}
        >
          {saving ? tc('saving') : t('speichern')}
        </Button>
      </div>
    </div>
  )
}

/** Eingabefelder der Buchung ohne eigenes Speichern. */
export function BuchungsFelder({
  id,
  form,
  onChange,
}: {
  id: string
  form: StayBookingFields
  onChange: (form: StayBookingFields) => void
}) {
  const t = useTranslations('buchung.form')
  const tStatus = useTranslations('buchung.status')
  const tc = useTranslations('common')
  const [moreOpen, setMoreOpen] = useState(false)
  const setForm = (update: (f: StayBookingFields) => StayBookingFields) => onChange(update(form))

  const field = (
    key: keyof StayBookingFields,
    label: string,
    opts: { placeholder?: string } = {}
  ) => (
    <div>
      <Label className="text-xs" htmlFor={`booking-${id}-${key}`}>
        {label}
      </Label>
      <Input
        id={`booking-${id}-${key}`}
        value={(form[key] as string | null) ?? ''}
        placeholder={opts.placeholder}
        onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))}
      />
    </div>
  )

  type DateKey = 'restzahlung_faellig_am' | 'buchungsdatum' | 'stornierungsfrist'

  // Datumsfelder über den Standard-Picker (Popover/Dialog) statt nativem Date-Input
  const dateField = (key: DateKey, label: string) => {
    const value = String(form[key] ?? '').slice(0, 10)
    return (
      <div className="col-span-2 sm:col-span-1">
        <div className="flex items-baseline justify-between gap-2">
          <Label className="text-xs">{label}</Label>
          {value ? (
            <button
              type="button"
              className="text-[11px] text-muted-foreground hover:text-foreground"
              onClick={() => setForm((f) => ({ ...f, [key]: '' }))}
            >
              {tc('remove')}
            </button>
          ) : null}
        </div>
        <CalendarDatePicker
          value={value}
          onChange={(ymd) => setForm((f) => ({ ...f, [key]: ymd }))}
          placeholder="Optional"
          dialogTitle={label}
        />
      </div>
    )
  }

  const rest = berechneRestzahlung(form)

  // Seltener gebrauchte Felder – eingeklappt; Zähler zeigt, wie viele davon ausgefüllt sind
  const moreFilled = [
    form.zugangscode,
    form.unterkunftstyp,
    form.kontakt_platz,
    form.anzahlung_betrag,
    form.restzahlung_faellig_am,
    form.buchungsdatum,
    form.stornierungsfrist,
    form.notizen_buchung,
  ].filter((v) => v != null && v !== '').length

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-2">
        <div>
          <Label className="text-xs">{t('status')}</Label>
          <Select
            value={form.buchungsstatus ?? '_none'}
            onValueChange={(v) =>
              setForm((f) => ({
                ...f,
                buchungsstatus: v === '_none' ? null : (v as Buchungsstatus),
              }))
            }
          >
            <SelectTrigger aria-label={t('status')}>
              <SelectValue placeholder="—" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="_none">—</SelectItem>
              {BUCHUNGSSTATUS_OPTIONS.map((s) => (
                <SelectItem key={s} value={s}>
                  {tStatus(s)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        {field('platznummer', t('platznummer'))}
        {field('buchungsnummer', t('buchungsnummer'))}
        <div>
          <Label className="text-xs">{t('preisGesamt')}</Label>
          <CurrencyInput
            value={form.preis_gesamt}
            currency={form.waehrung}
            onChange={(preis_gesamt) => setForm((f) => ({ ...f, preis_gesamt }))}
          />
        </div>
        {field('checkin_zeit', t('checkin'), { placeholder: t('checkinPlaceholder') })}
        {field('checkout_zeit', t('checkout'), { placeholder: t('checkoutPlaceholder') })}
      </div>

      {/* Immer im DOM, damit Screenreader Änderungen beim Tippen ansagen */}
      <p aria-live="polite" className="text-sm">
        {rest.offen && rest.betrag !== null
          ? t.rich('offeneRestzahlung', {
              betrag: formatBookingMoney(rest.betrag, form.waehrung),
              strong: (chunks) => <strong className="tabular-nums text-brand-heading">{chunks}</strong>,
            })
          : null}
      </p>

      <div className="border-t border-subtle pt-2">
        <button
          type="button"
          onClick={() => setMoreOpen((o) => !o)}
          aria-expanded={moreOpen}
          aria-controls={`booking-${id}-more`}
          className="flex w-full items-center justify-between gap-2 rounded-md py-1.5 text-left text-sm font-medium text-brand-heading hover:text-foreground"
        >
          <span>
            {t('weitereFelder')}
            <span className="ml-1.5 text-xs font-normal text-muted-foreground">
              {moreFilled > 0 ? t('ausgefuellt', { count: moreFilled }) : t('weitereFelderHinweis')}
            </span>
          </span>
          <ChevronDown
            className={cn('h-4 w-4 shrink-0 transition-transform', moreOpen && 'rotate-180')}
            aria-hidden
          />
        </button>
        <Aufklappen offen={moreOpen}>
          <div id={`booking-${id}-more`} className="mt-2 space-y-2">
            <div className="grid grid-cols-2 gap-2">
              {field('zugangscode', t('zugangscode'))}
              {field('unterkunftstyp', t('unterkunftstyp'), { placeholder: t('unterkunftstypPlaceholder') })}
              <div className="col-span-2">
                {field('kontakt_platz', t('kontaktPlatz'), { placeholder: t('kontaktPlatzPlaceholder') })}
              </div>
              <div>
                <Label className="text-xs">{t('anzahlung')}</Label>
                <CurrencyInput
                  value={form.anzahlung_betrag}
                  currency={form.waehrung}
                  onChange={(anzahlung_betrag) => setForm((f) => ({ ...f, anzahlung_betrag }))}
                />
              </div>
              {dateField('restzahlung_faellig_am', t('restzahlungFaellig'))}
              {dateField('buchungsdatum', t('gebuchtAm'))}
              {dateField('stornierungsfrist', t('stornierungsfrist'))}
            </div>
            <div>
              <Label className="text-xs" htmlFor={`booking-${id}-notizen_buchung`}>
                {t('notizen')}
              </Label>
              <Textarea
                id={`booking-${id}-notizen_buchung`}
                rows={3}
                value={form.notizen_buchung ?? ''}
                onChange={(e) => setForm((f) => ({ ...f, notizen_buchung: e.target.value }))}
              />
            </div>
          </div>
        </Aufklappen>
      </div>
    </div>
  )
}
