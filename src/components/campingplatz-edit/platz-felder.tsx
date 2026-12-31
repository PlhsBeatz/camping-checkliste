'use client'

import type { ReactNode } from 'react'
import * as RadioGroupPrimitive from '@radix-ui/react-radio-group'
import { Check, Search } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { LandSelect } from '@/components/land-select'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import {
  istNeuGewaehlt,
  type Abweichung,
  type CampingplatzFormular,
  type PflichtFeld,
} from '@/lib/campingplatz-formular'
import { formatLand } from '@/lib/i18n/format'
import type { PlaceChangeField } from '@/lib/place-field-changes'
import { cn } from '@/lib/utils'
import { Abschnitt } from './abschnitt'
import { FeldFehler } from './platz-suche'

type TextFeld = 'name' | 'adresse' | 'ort' | 'bundesland' | 'webseite' | 'telefon'

export function PlatzFelder({
  form,
  onChange,
  abweichungen,
  fehler,
  ausGoogle,
  onSuchen,
  neu,
}: {
  form: CampingplatzFormular
  onChange: (felder: Partial<CampingplatzFormular>) => void
  abweichungen: Abweichung[]
  fehler: Partial<Record<PflichtFeld, string>>
  /** Angaben eines neuen Platzes stammen aus Google */
  ausGoogle: boolean
  /** Suche in Google Maps öffnen; fehlt ohne Google-Dienste */
  onSuchen?: () => void
  neu: boolean
}) {
  const t = useTranslations('campingplaetze.edit')
  // Was gerade verglichen wird, steht oben zur Wahl und nicht noch einmal im Formular
  const imVergleich = (field: PlaceChangeField) => abweichungen.some((a) => a.field === field)

  const feld = (name: TextFeld, extra?: { type?: string; pflicht?: boolean; platzhalter?: string }) => {
    if (imVergleich(name)) return null
    const meldung = name === 'name' || name === 'ort' ? fehler[name] : undefined
    return (
      <div className="min-w-0 space-y-1.5">
        <Label htmlFor={`cp-${name}`}>
          {t(`feld.${name}`)}
          {extra?.pflicht && ' *'}
        </Label>
        <Input
          id={`cp-${name}`}
          type={extra?.type ?? 'text'}
          value={form[name]}
          onChange={(e) => onChange({ [name]: e.target.value })}
          placeholder={extra?.platzhalter}
          aria-required={extra?.pflicht}
          aria-invalid={meldung ? true : undefined}
          aria-describedby={meldung ? `cp-${name}-fehler` : undefined}
          className={cn(meldung && 'border-destructive ring-1 ring-destructive')}
        />
        <FeldFehler id={`cp-${name}-fehler`} text={meldung} />
      </div>
    )
  }

  const kontakt = (['webseite', 'telefon', 'oeffnungszeiten'] as const).some((f) => !imVergleich(f))

  return (
    <div className="space-y-6">
      {ausGoogle && onSuchen && (
        <div className="flex items-center justify-between gap-2 rounded-lg bg-brand-muted py-1 pl-3.5 pr-1">
          <p role="status" className="flex items-center gap-2 text-sm font-medium">
            <Check className="h-4 w-4 shrink-0" aria-hidden />
            {t('ausGoogle')}
          </p>
          <Button type="button" variant="ghost" className="h-11 shrink-0 hover:bg-card" onClick={onSuchen}>
            {t('neuSuchen')}
          </Button>
        </div>
      )}
      {abweichungen.length > 0 && <Vergleich form={form} abweichungen={abweichungen} onChange={onChange} />}
      <div className="space-y-4">
        {feld('name', { pflicht: true })}
        {feld('adresse', { platzhalter: t('adresseBeispiel') })}
        <div className="grid items-start gap-4 md:grid-cols-2">
          {feld('ort', { pflicht: true })}
          {feld('bundesland')}
          {!imVergleich('land') && (
            <div className="min-w-0 space-y-1.5">
              <Label htmlFor="cp-land">{`${t('feld.land')} *`}</Label>
              <LandSelect id="cp-land" value={form.land} onChange={(land) => onChange({ land })} />
            </div>
          )}
        </div>
      </div>
      {kontakt && (
        <Abschnitt titel={t('kontakt')}>
          <div className="grid items-start gap-4 md:grid-cols-2">
            {feld('webseite', { type: 'url', platzhalter: 'https://…' })}
            {feld('telefon', { type: 'tel', platzhalter: '+49 …' })}
          </div>
          {!imVergleich('oeffnungszeiten') && (
            <div className="space-y-1.5">
              <Label htmlFor="cp-oeffnung">{t('feld.oeffnungszeiten')}</Label>
              <Textarea
                id="cp-oeffnung"
                rows={form.oeffnungszeiten.includes('\n') ? 7 : 2}
                value={form.oeffnungszeiten}
                onChange={(e) => onChange({ oeffnungszeiten: e.target.value })}
                placeholder={t('oeffnungszeitenBeispiel')}
              />
            </div>
          )}
        </Abschnitt>
      )}
      {onSuchen && !ausGoogle && (
        <Abschnitt titel={t('googleMaps')}>
          <p className="text-sm text-muted-foreground">{neu ? t('googleSuchenNeu') : t('googleSuchenHinweis')}</p>
          <Button type="button" variant="outline" className="h-11" onClick={onSuchen}>
            <Search className="mr-2 h-4 w-4" aria-hidden />
            {neu ? t('googleSuchen') : t('anderenEintrag')}
          </Button>
        </Abschnitt>
      )}
    </div>
  )
}

/** „Bisher“ und „Neu gefunden“ je Feld; die Wahl steht im Formular und gilt mit dem Speichern. */
function Vergleich({
  form,
  abweichungen,
  onChange,
}: {
  form: CampingplatzFormular
  abweichungen: Abweichung[]
  onChange: (felder: Partial<CampingplatzFormular>) => void
}) {
  const t = useTranslations('campingplaetze.edit')
  const neue = abweichungen.filter((a) => istNeuGewaehlt(form, a)).length
  return (
    <section className="space-y-4 rounded-lg border border-accent-orange p-3.5" data-vergleich>
      <div role="status">
        <h4 className="text-base font-semibold text-accent-orange">{t('abweichungen', { count: abweichungen.length })}</h4>
        <p className="text-sm text-muted-foreground">{t('abweichungenNeu', { count: neue })}</p>
      </div>
      {abweichungen.map((a) => {
        const zeige = (wert: string) =>
          (a.field === 'land' ? formatLand(wert) : wert).trim() || t('nichtAngegeben')
        return (
          <RadioGroupPrimitive.Root
            key={a.field}
            aria-label={t(`feld.${a.field}`)}
            value={istNeuGewaehlt(form, a) ? 'neu' : form[a.field] === a.bisher ? 'bisher' : ''}
            onValueChange={(wahl) => onChange({ [a.field]: wahl === 'neu' ? a.neu : a.bisher })}
          >
            <p className="mb-1.5 text-sm font-medium" aria-hidden>
              {t(`feld.${a.field}`)}
            </p>
            <div className="grid gap-1.5 md:grid-cols-2">
              <Wahl value="bisher" titel={t('bisher')}>
                {zeige(a.bisher)}
              </Wahl>
              <Wahl value="neu" titel={t('neuGefunden')}>
                {zeige(a.neu)}
              </Wahl>
            </div>
          </RadioGroupPrimitive.Root>
        )
      })}
    </section>
  )
}

function Wahl({ value, titel, children }: { value: string; titel: string; children: ReactNode }) {
  return (
    <RadioGroupPrimitive.Item
      value={value}
      className="group flex min-h-14 min-w-0 items-start gap-3 rounded-md border border-input px-3 py-2 text-left transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring data-[state=checked]:border-primary data-[state=checked]:bg-brand-muted"
    >
      <span
        aria-hidden
        className="mt-1 flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full border border-muted-foreground group-data-[state=checked]:border-primary dark:group-data-[state=checked]:border-foreground"
      >
        <RadioGroupPrimitive.Indicator className="h-2.5 w-2.5 rounded-full bg-primary dark:bg-foreground" />
      </span>
      <span className="min-w-0">
        <span className="block text-[13px] text-muted-foreground">{titel}</span>
        <span className="block whitespace-pre-line text-sm font-medium [overflow-wrap:anywhere]">{children}</span>
      </span>
    </RadioGroupPrimitive.Item>
  )
}
