'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import type { VacationCampingStay } from '@/lib/db/types'
import type { UrlaubCampingplatzEmail } from '@/lib/booking-types'
import {
  BUCHUNGSSTATUS_LABELS,
  BUCHUNGSSTATUS_OPTIONS,
  EMAIL_TYP_LABELS,
  type Buchungsstatus,
  type StayBookingFields,
} from '@/lib/booking-types'
import { ChevronDown, ChevronUp, Copy, ExternalLink, Mail } from 'lucide-react'
import { GmailOpenLink } from '@/components/gmail-open-link'
import { buildPlatzplanUrl } from '@/lib/platzplan-url'
import { useBottomToast } from '@/components/undo-toast'
import { CurrencyInput } from '@/components/currency-input'
import { toast } from 'sonner'

type FormProps = {
  stay: VacationCampingStay
  /** Nach erfolgreichem Speichern (Rückmeldung an den Nutzer übernimmt der Aufrufer). */
  onSaved?: () => void
  /** Optionaler Abbrechen-Button (z. B. im Modal). */
  onCancel?: () => void
}

/** Formular für die Buchungsdaten eines Aufenthalts (PATCH /api/vacations/stays/:id/booking). */
export function StayBookingForm({ stay, onSaved, onCancel }: FormProps) {
  const [saving, setSaving] = useState(false)
  const [form, setForm] = useState<StayBookingFields>({
    platznummer: stay.platznummer ?? '',
    buchungsnummer: stay.buchungsnummer ?? '',
    buchungsstatus: (stay.buchungsstatus as Buchungsstatus | null) ?? null,
    checkin_zeit: stay.checkin_zeit ?? '',
    checkout_zeit: stay.checkout_zeit ?? '',
    zugangscode: stay.zugangscode ?? '',
    unterkunftstyp: stay.unterkunftstyp ?? '',
    preis_gesamt: stay.preis_gesamt ?? null,
    waehrung: stay.waehrung ?? 'EUR',
    anzahlung_betrag: stay.anzahlung_betrag ?? null,
    restzahlung_faellig_am: stay.restzahlung_faellig_am ?? '',
    buchungsdatum: stay.buchungsdatum ?? '',
    stornierungsfrist: stay.stornierungsfrist ?? '',
    kontakt_platz: stay.kontakt_platz ?? '',
    notizen_buchung: stay.notizen_buchung ?? '',
  })

  const save = async () => {
    setSaving(true)
    try {
      const res = await fetch(`/api/vacations/stays/${stay.id}/booking`, {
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
      if (!data.success) {
        toast.error(data.error ?? 'Speichern fehlgeschlagen')
        return
      }
      onSaved?.()
    } catch {
      toast.error('Speichern fehlgeschlagen')
    } finally {
      setSaving(false)
    }
  }

  const field = (key: keyof StayBookingFields, label: string, placeholder?: string) => (
    <div>
      <Label className="text-xs" htmlFor={`booking-${stay.id}-${key}`}>
        {label}
      </Label>
      <Input
        id={`booking-${stay.id}-${key}`}
        value={(form[key] as string | null) ?? ''}
        placeholder={placeholder}
        onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))}
      />
    </div>
  )

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-2">
        {field('platznummer', 'Platznummer')}
        {field('buchungsnummer', 'Buchungsnummer')}
        <div>
          <Label className="text-xs">Status</Label>
          <Select
            value={form.buchungsstatus ?? '_none'}
            onValueChange={(v) =>
              setForm((f) => ({
                ...f,
                buchungsstatus: v === '_none' ? null : (v as Buchungsstatus),
              }))
            }
          >
            <SelectTrigger aria-label="Status">
              <SelectValue placeholder="—" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="_none">—</SelectItem>
              {BUCHUNGSSTATUS_OPTIONS.map((s) => (
                <SelectItem key={s} value={s}>
                  {BUCHUNGSSTATUS_LABELS[s]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        {field('unterkunftstyp', 'Unterkunftstyp')}
        {field('checkin_zeit', 'Check-in')}
        {field('checkout_zeit', 'Check-out')}
        {field('zugangscode', 'Zugangscode')}
        {field('kontakt_platz', 'Kontakt Platz', 'Telefon, E-Mail am Platz')}
        <div>
          <Label className="text-xs">Preis gesamt</Label>
          <CurrencyInput
            value={form.preis_gesamt}
            currency={form.waehrung}
            onChange={(preis_gesamt) => setForm((f) => ({ ...f, preis_gesamt }))}
          />
        </div>
        <div>
          <Label className="text-xs">Anzahlung</Label>
          <CurrencyInput
            value={form.anzahlung_betrag}
            currency={form.waehrung}
            onChange={(anzahlung_betrag) => setForm((f) => ({ ...f, anzahlung_betrag }))}
          />
        </div>
      </div>
      {field('notizen_buchung', 'Notizen Buchung')}
      <div className="flex gap-2">
        {onCancel && (
          <Button type="button" variant="outline" className="flex-1" onClick={onCancel}>
            Abbrechen
          </Button>
        )}
        <Button
          type="button"
          size={onCancel ? 'default' : 'sm'}
          className={onCancel ? 'flex-1' : undefined}
          disabled={saving}
          onClick={() => void save()}
        >
          {saving ? 'Speichern…' : 'Buchung speichern'}
        </Button>
      </div>
    </div>
  )
}

type Props = {
  stay: VacationCampingStay
  emails?: UrlaubCampingplatzEmail[]
  canEdit?: boolean
  onSaved?: () => void
}

/** Kompakte Buchungs-Box mit aufklappbarem Formular (Urlaub bearbeiten). */
export function CampingStayBookingPanel({ stay, emails = [], canEdit = false, onSaved }: Props) {
  const [open, setOpen] = useState(false)
  const { showBottomToast, bottomToast } = useBottomToast()

  const hasBookingSummary =
    Boolean(stay.platznummer || stay.buchungsnummer || stay.buchungsstatus) ||
    stay.preis_gesamt != null ||
    stay.anzahlung_betrag != null ||
    Boolean(stay.checkin_zeit || stay.checkout_zeit || stay.zugangscode || stay.unterkunftstyp) ||
    Boolean(stay.restzahlung_faellig_am) ||
    Boolean(stay.kontakt_platz || stay.notizen_buchung || stay.buchung_abreise_extra_tag) ||
    emails.length > 0

  const platzplanUrl = buildPlatzplanUrl(stay.campingplatz, stay.platznummer)

  const copyPlatznummer = async () => {
    if (!stay.platznummer) return
    try {
      await navigator.clipboard.writeText(stay.platznummer)
      toast.success('Platznummer kopiert')
    } catch {
      toast.error('Kopieren fehlgeschlagen')
    }
  }

  if (!hasBookingSummary && !canEdit) return null

  return (
    <>
      <div className="mt-2 rounded-lg border border-dashed border-subtle bg-muted/20 px-3 py-2 text-sm">
        {(stay.platznummer || stay.buchungsnummer || stay.buchungsstatus) && (
          <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground mb-2">
            {stay.platznummer && (
              <span>
                Platz <strong className="text-foreground">{stay.platznummer}</strong>
              </span>
            )}
            {stay.buchungsnummer && <span>Buchung: {stay.buchungsnummer}</span>}
            {stay.buchungsstatus && (
              <span>
                {BUCHUNGSSTATUS_LABELS[stay.buchungsstatus as Buchungsstatus] ??
                  stay.buchungsstatus}
              </span>
            )}
            {stay.kontakt_platz && <span>Kontakt: {stay.kontakt_platz}</span>}
          </div>
        )}

        {emails.length > 0 && (
          <div className="flex flex-wrap gap-2 mb-2">
            {emails.map((em) => (
              <span
                key={em.id}
                className="inline-flex items-center gap-1 rounded-full bg-background px-2 py-0.5 text-[11px] border"
              >
                <Mail className="h-3 w-3" />
                {EMAIL_TYP_LABELS[em.email_typ]}
                {em.gmail_suchlink && (
                  <GmailOpenLink
                    webHref={em.gmail_suchlink}
                    className="text-brand-heading hover:underline inline-flex items-center gap-0.5"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <ExternalLink className="h-3 w-3" />
                  </GmailOpenLink>
                )}
              </span>
            ))}
          </div>
        )}

        <div className="flex flex-wrap gap-2">
          {platzplanUrl && (
            <Button type="button" variant="outline" size="sm" className="h-7 text-xs" asChild>
              <a href={platzplanUrl} target="_blank" rel="noopener noreferrer">
                Platzplan
                <ExternalLink className="ml-1 h-3 w-3" />
              </a>
            </Button>
          )}
          <Button type="button" variant="outline" size="sm" className="h-7 text-xs" asChild>
            <a href={`/tools/sonnen-ausrichtung?mode=planung&stayId=${encodeURIComponent(stay.id)}`}>
              Sonnen-Vorschau
            </a>
          </Button>
          {stay.platznummer && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 text-xs"
              onClick={() => void copyPlatznummer()}
            >
              <Copy className="mr-1 h-3 w-3" />
              Platznr.
            </Button>
          )}
          {canEdit && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 text-xs ml-auto"
              onClick={() => setOpen((o) => !o)}
            >
              Buchung{' '}
              {open ? <ChevronUp className="ml-1 h-3 w-3" /> : <ChevronDown className="ml-1 h-3 w-3" />}
            </Button>
          )}
        </div>

        {canEdit && open && (
          <div className="mt-3 border-t pt-3">
            <StayBookingForm
              stay={stay}
              onSaved={() => {
                showBottomToast('Buchungsdaten gespeichert')
                onSaved?.()
              }}
            />
          </div>
        )}
      </div>
      {bottomToast}
    </>
  )
}
