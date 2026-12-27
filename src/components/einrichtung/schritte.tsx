'use client'

import { useId } from 'react'
import { useTranslations } from 'next-intl'
import { Baby, Bus, Car, Caravan, Info, Package, Plus, Users, X, type LucideIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { MAX_PERSONEN, type Fahrzeugrolle } from '@/lib/einrichtung'
import { formatList, formatNumber } from '@/lib/i18n/format'
import { DETAILGRADE, REISEARTEN, type Detailgrad, type Reiseart } from '@/lib/katalog/starter-katalog'
import { cn } from '@/lib/utils'
import { Flaeche, Symbolkachel, Wahl, WahlHaken } from './bausteine'
import { GefaehrtBild } from './stellplatz-szene'

const ROLLEN_ICON: Record<Fahrzeugrolle, LucideIcon> = { auto: Car, wohnwagen: Caravan, wohnmobil: Bus }
/** Weiße Schrift bleibt auf allen Farben gut lesbar */
export const AVATARFARBEN = ['#2d6e8e', '#b8462f', '#8a6208', '#4f7a26', '#6b4c8a', '#7a5230']
export const FELD = 'h-12 rounded-xl text-base'

export function Willkommen() {
  const t = useTranslations('einrichtung')
  const zeilen = [
    ['reiseart', Caravan],
    ['personen', Users],
    ['fahrzeuge', Car],
    ['ausruestung', Package],
  ] as const
  return (
    <div className="space-y-5 lg:space-y-7">
      <p className="font-semibold">{t('willkommen.ueberschrift')}</p>
      <ol className="space-y-3.5 lg:space-y-5">
        {zeilen.map(([name, Icon]) => (
          <li key={name} className="flex items-center gap-4">
            <Symbolkachel icon={Icon} className="bg-primary text-white" />
            <span>
              <span className="block text-lg font-bold leading-tight">{t(`willkommen.${name}.titel`)}</span>
              <span className="text-sm text-muted-foreground">{t(`willkommen.${name}.text`)}</span>
            </span>
          </li>
        ))}
      </ol>
    </div>
  )
}

export function ReiseartSchritt({ wert, onChange }: { wert: Reiseart; onChange: (r: Reiseart) => void }) {
  const t = useTranslations('einrichtung.reiseart')
  return (
    <div className="space-y-3">
      {REISEARTEN.map((r) => (
        <Wahl
          key={r}
          gewaehlt={wert === r}
          onClick={() => onChange(r)}
          className="flex w-full items-center gap-4 rounded-2xl p-3 text-left lg:gap-5 lg:p-4"
        >
          <span className="h-[70px] w-[104px] shrink-0 rounded-xl bg-[#dfeee6] p-1.5 lg:h-24 lg:w-36">
            <GefaehrtBild reiseart={r} className="h-full w-full" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-lg font-bold lg:text-xl">{t(`${r}.titel`)}</span>
            <span className="block text-sm leading-snug">{t(`${r}.text`)}</span>
          </span>
          <WahlHaken sichtbar={wert === r} className="h-6 w-6" />
        </Wahl>
      ))}
    </div>
  )
}

export interface PersonEingabe {
  id: string
  name: string
  kind: boolean
  verknuepft: boolean
}

export function PersonenSchritt({
  haushaltName,
  onHaushaltName,
  personen,
  onPersonen,
  eigeneId,
}: {
  haushaltName: string
  onHaushaltName: (name: string) => void
  personen: PersonEingabe[]
  onPersonen: (personen: PersonEingabe[]) => void
  eigeneId: string | null
}) {
  const t = useTranslations('einrichtung.personen')
  const id = useId()
  const aendere = (pid: string, teil: Partial<PersonEingabe>) =>
    onPersonen(personen.map((p) => (p.id === pid ? { ...p, ...teil } : p)))
  return (
    <div className="space-y-4">
      <div className="space-y-1.5">
        <Label htmlFor={id}>{t('haushalt')}</Label>
        <Input
          id={id}
          value={haushaltName}
          maxLength={100}
          onChange={(e) => onHaushaltName(e.target.value)}
          className={FELD}
        />
      </div>
      <Flaeche className="px-3">
        <ul className="divide-y divide-border">
          {personen.map((p, i) => (
            <li key={p.id} className="flex items-center gap-2 py-2">
              <span
                aria-hidden
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full font-bold text-white"
                style={{ backgroundColor: AVATARFARBEN[i % AVATARFARBEN.length] }}
              >
                {p.name.trim().charAt(0).toUpperCase() || '?'}
              </span>
              <Input
                aria-label={t('nameVon', { nr: i + 1 })}
                placeholder={t('name')}
                value={p.name}
                maxLength={100}
                autoComplete="off"
                // Neue Zeile entsteht nur per Knopfdruck
                autoFocus={!p.name && i > 0}
                onChange={(e) => aendere(p.id, { name: e.target.value })}
                className="h-11 min-w-0 flex-1 rounded-lg px-2 text-base font-semibold"
              />
              {p.id === eigeneId && (
                <span className="shrink-0 rounded-lg bg-brand-muted px-2 py-1 text-xs font-semibold text-brand-heading">
                  {t('du')}
                </span>
              )}
              {!p.verknuepft && (
                <>
                  <Wahl
                    gewaehlt={p.kind}
                    onClick={() => aendere(p.id, { kind: !p.kind })}
                    aria-label={t('kindVon', { name: p.name || t('person') })}
                    className="flex h-11 shrink-0 items-center gap-1.5 rounded-full px-3 text-sm font-semibold"
                  >
                    <Baby aria-hidden className="h-4 w-4" />
                    {t('kind')}
                  </Wahl>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-11 w-9 shrink-0 text-muted-foreground hover:bg-muted hover:text-foreground"
                    aria-label={t('entfernen', { name: p.name || t('person') })}
                    onClick={() => onPersonen(personen.filter((q) => q.id !== p.id))}
                  >
                    <X aria-hidden className="h-5 w-5" />
                  </Button>
                </>
              )}
            </li>
          ))}
        </ul>
        {personen.length < MAX_PERSONEN && (
          <Button
            type="button"
            variant="ghost"
            className="my-1.5 h-12 w-full justify-start gap-4 px-2 text-base font-semibold text-brand-heading hover:bg-muted hover:text-foreground"
            onClick={() =>
              onPersonen([...personen, { id: crypto.randomUUID(), name: '', kind: false, verknuepft: false }])
            }
          >
            <Plus aria-hidden className="h-6 w-6" />
            {t('hinzufuegen')}
          </Button>
        )}
      </Flaeche>
    </div>
  )
}

export interface FahrzeugEingabe {
  rolle: Fahrzeugrolle
  name: string
  gesamt: string
  leer: string
}

/** Zuladung in kg oder `null`, solange die Gewichte unvollständig oder unstimmig sind */
export function zuladung(f: Pick<FahrzeugEingabe, 'gesamt' | 'leer'>): number | null {
  if (!f.leer || !(Number(f.gesamt) > 0)) return null
  const rest = Number(f.gesamt) - Number(f.leer)
  return rest >= 0 ? rest : null
}

export function FahrzeugeSchritt({
  fahrzeuge,
  geschaetzt,
  onChange,
  onSchaetzen,
}: {
  fahrzeuge: FahrzeugEingabe[]
  geschaetzt: boolean
  onChange: (rolle: Fahrzeugrolle, teil: Partial<Pick<FahrzeugEingabe, 'gesamt' | 'leer'>>) => void
  onSchaetzen: () => void
}) {
  const t = useTranslations('einrichtung.fahrzeuge')
  const id = useId()
  return (
    <div className="space-y-4">
      {fahrzeuge.map((f) => {
        const rest = zuladung(f)
        const unstimmig = rest === null && f.gesamt !== '' && f.leer !== ''
        const feld = (name: 'gesamt' | 'leer') => (
          <div className="flex flex-col justify-end gap-1.5">
            <Label htmlFor={`${id}-${f.rolle}-${name}`} className="leading-snug">
              {t(name)}
            </Label>
            <Input
              id={`${id}-${f.rolle}-${name}`}
              inputMode="numeric"
              autoComplete="off"
              maxLength={5}
              value={f[name]}
              aria-invalid={unstimmig}
              aria-describedby={`${id}-${f.rolle}-rest`}
              onChange={(e) => onChange(f.rolle, { [name]: e.target.value.replace(/\D/g, '') })}
              className={FELD}
            />
          </div>
        )
        return (
          <Flaeche key={f.rolle} className="p-4">
            <fieldset>
              <legend className="sr-only">{f.name}</legend>
              <div className="mb-3 flex items-center gap-3">
                <Symbolkachel icon={ROLLEN_ICON[f.rolle]} />
                <span aria-hidden className="min-w-0 flex-1 truncate text-lg font-bold">
                  {f.name}
                </span>
                <span id={`${id}-${f.rolle}-rest`} aria-live="polite" className="text-right">
                  <span className="block text-xs text-muted-foreground">{t('zuladung')}</span>
                  <span className={cn('text-lg font-bold', unstimmig && 'text-sm text-destructive-text')}>
                    {rest !== null ? t('kg', { wert: formatNumber(rest) }) : unstimmig ? t('unstimmig') : '–'}
                  </span>
                </span>
              </div>
              <div className="grid grid-cols-2 gap-3">
                {feld('gesamt')}
                {feld('leer')}
              </div>
            </fieldset>
          </Flaeche>
        )
      })}
      {geschaetzt ? (
        <p role="status" className="flex items-start gap-3 rounded-xl bg-brand-muted px-4 py-3 text-sm">
          <Info aria-hidden className="mt-0.5 h-5 w-5 shrink-0" />
          {t('geschaetzt')}
        </p>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-x-3">
          <span className="text-sm text-muted-foreground">{t('fahrzeugschein')}</span>
          <Button type="button" variant="link" className="h-11 px-0 text-brand-heading underline" onClick={onSchaetzen}>
            {t('schaetzen')}
          </Button>
        </div>
      )}
    </div>
  )
}

export interface Bereich {
  id: string
  titel: string
  anzahl: number
}

const OHNE_PACKORT = 'ohne'

export function AusruestungSchritt(props: {
  grad: Detailgrad
  onGrad: (g: Detailgrad) => void
  anzahlJeGrad: Record<Detailgrad, number>
  bereiche: Bereich[]
  abgewaehlt: ReadonlySet<string>
  onBereich: (id: string) => void
  immerDabei: boolean
  onImmerDabei: (an: boolean) => void
  packorte: Array<{ id: string; name: string }>
  packort: string | null
  onPackort: (id: string | null) => void
  busy: boolean
  onExcel: () => void
  onNurKategorien: () => void
}) {
  const t = useTranslations('einrichtung.ausruestung')
  const id = useId()
  return (
    <div className="space-y-5">
      <fieldset>
        <legend className="mb-2 text-sm font-semibold">{t('detailgradFrage')}</legend>
        <div className="grid grid-cols-3 gap-2">
          {DETAILGRADE.map((g) => (
            <Wahl
              key={g}
              gewaehlt={props.grad === g}
              onClick={() => props.onGrad(g)}
              className="min-h-16 rounded-xl px-1 py-2"
            >
              <span className="block font-bold">{t(`detailgrad.${g}`)}</span>
              <span className="block text-xs sm:text-sm">{t('anzahl', { anzahl: props.anzahlJeGrad[g] })}</span>
            </Wahl>
          ))}
        </div>
        <p className="mt-2 text-sm text-muted-foreground">{t(`detailgradHinweis.${props.grad}`)}</p>
      </fieldset>
      <fieldset>
        <legend className="mb-2 text-sm font-semibold">{t('bereiche')}</legend>
        <div className="flex flex-wrap gap-2">
          {props.bereiche.map((b) => {
            const an = !props.abgewaehlt.has(b.id)
            return (
              <Wahl
                key={b.id}
                gewaehlt={an}
                onClick={() => props.onBereich(b.id)}
                className="flex min-h-11 items-center gap-2 rounded-full px-3.5 text-sm font-semibold"
              >
                {b.titel}
                <span className="font-normal">{b.anzahl}</span>
              </Wahl>
            )
          })}
        </div>
      </fieldset>
      <Flaeche className="divide-y divide-border px-4">
        <div className="flex min-h-16 items-center justify-between gap-3 py-2">
          <div>
            <Label htmlFor={`${id}-immer`} className="text-base font-semibold">
              {t('immerDabei')}
            </Label>
            <p id={`${id}-immer-text`} className="text-sm text-muted-foreground">
              {t('immerDabeiText')}
            </p>
          </div>
          <Switch
            id={`${id}-immer`}
            aria-describedby={`${id}-immer-text`}
            checked={props.immerDabei}
            onCheckedChange={props.onImmerDabei}
          />
        </div>
        <div className="flex min-h-16 items-center justify-between gap-3 py-2">
          <Label htmlFor={`${id}-packort`} className="text-base font-semibold">
            {t('packort')}
          </Label>
          <Select
            value={props.packort ?? OHNE_PACKORT}
            onValueChange={(v) => props.onPackort(v === OHNE_PACKORT ? null : v)}
          >
            <SelectTrigger id={`${id}-packort`} className="h-11 w-44">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {props.packorte.map((p) => (
                <SelectItem key={p.id} value={p.id}>
                  {p.name}
                </SelectItem>
              ))}
              <SelectItem value={OHNE_PACKORT}>{t('ohnePackort')}</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </Flaeche>
      <div className="flex flex-wrap items-center gap-x-5 text-sm text-muted-foreground">
        <span>{t('andersFrage')}</span>
        <Button
          type="button"
          variant="link"
          disabled={props.busy}
          className="h-11 px-0 text-brand-heading underline"
          onClick={props.onExcel}
        >
          {t('excel')}
        </Button>
        <Button
          type="button"
          variant="link"
          disabled={props.busy || props.abgewaehlt.size >= props.bereiche.length}
          className="h-11 px-0 text-brand-heading underline"
          onClick={props.onNurKategorien}
        >
          {t('nurKategorien')}
        </Button>
      </div>
    </div>
  )
}

export function Startklar({
  personen,
  fahrzeuge,
  gegenstaende,
  geschaetzt,
}: {
  personen: Array<{ kind: boolean }>
  fahrzeuge: string[]
  gegenstaende: number
  geschaetzt: boolean
}) {
  const t = useTranslations('einrichtung.fertig')
  const kinder = personen.filter((p) => p.kind).length
  const karten: Array<[number, string, string, LucideIcon]> = [
    [
      personen.length,
      t('personen', { anzahl: personen.length }),
      t('personenText', { erwachsene: personen.length - kinder, kinder }),
      Users,
    ],
    [fahrzeuge.length, t('fahrzeuge', { anzahl: fahrzeuge.length }), formatList(fahrzeuge), Car],
    [
      gegenstaende,
      t('gegenstaende', { anzahl: gegenstaende }),
      gegenstaende > 0 ? t('gegenstaendeText') : t('gegenstaendeLeer'),
      Package,
    ],
  ]
  return (
    <div className="space-y-5">
      <ul className="grid gap-3 sm:grid-cols-3">
        {karten.map(([zahl, titel, text, Icon]) => (
          <li
            key={titel}
            className="flex items-center gap-4 rounded-2xl border border-subtle bg-card p-4 shadow-sm sm:flex-col sm:items-start sm:gap-3"
          >
            <Symbolkachel icon={Icon} />
            <span className="min-w-11 text-4xl font-bold leading-none tracking-tight">{formatNumber(zahl)}</span>
            <span className="min-w-0">
              <span className="block font-semibold">{titel}</span>
              <span className="block text-sm text-muted-foreground">{text}</span>
            </span>
          </li>
        ))}
      </ul>
      {geschaetzt && (
        <p className="flex items-start gap-3 rounded-xl bg-brand-muted px-4 py-3 text-sm">
          <Info aria-hidden className="mt-0.5 h-5 w-5 shrink-0" />
          {t('geschaetzt')}
        </p>
      )}
    </div>
  )
}
