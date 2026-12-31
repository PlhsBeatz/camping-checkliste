'use client'

import {
  Caravan,
  CircleMinus,
  CirclePlus,
  EyeOff,
  Moon,
  Plus,
  SquareParking,
  Star,
  ThumbsUp,
  X,
  type LucideIcon,
} from 'lucide-react'
import { useTranslations } from 'next-intl'
import { AuswahlListe } from '@/components/auswahl-felder'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { VORHABEN, type CampingplatzFormular, type PlatzTyp, type Vorhaben } from '@/lib/campingplatz-formular'
import { Abschnitt } from './abschnitt'

const VORHABEN_SYMBOL: Record<Vorhaben, LucideIcon> = { liebling: Star, infrage: ThumbsUp, nicht: EyeOff }
const TYPEN: { typ: PlatzTyp; icon: LucideIcon }[] = [
  { typ: 'Urlaubsplatz', icon: Caravan },
  { typ: 'Durchreise', icon: Moon },
  { typ: 'Stellplatz', icon: SquareParking },
]

/** Hinweis für Favoriten, die bisher in der Liste ausgeblendet waren */
export function LieblingHinweis() {
  const t = useTranslations('campingplaetze.edit')
  return (
    <p role="note" className="rounded-lg border border-accent-orange bg-[hsl(var(--accent-orange)/0.1)] px-3.5 py-3 text-sm leading-snug text-foreground">
      {t('lieblingHinweis')}
    </p>
  )
}

export function BewertungBereich({
  form,
  onChange,
  hinweis,
}: {
  form: CampingplatzFormular
  onChange: (felder: Partial<CampingplatzFormular>) => void
  hinweis: boolean
}) {
  const t = useTranslations('campingplaetze.edit')
  const tv = useTranslations('campingplaetze.vorhaben')
  return (
    <div className="space-y-6">
      <div className="grid gap-4 md:grid-cols-2">
        {hinweis && (
          <div className="md:col-span-2">
            <LieblingHinweis />
          </div>
        )}
        <AuswahlListe
          label={tv('titel')}
          wert={form.vorhaben}
          onWertChange={(vorhaben) => onChange({ vorhaben })}
          optionen={VORHABEN.map((v) => ({
            value: v,
            label: tv(`${v}.name`),
            beschreibung: tv(`${v}.beschreibung`),
            icon: VORHABEN_SYMBOL[v],
          }))}
        />
        <AuswahlListe
          label={t('platzTyp')}
          wert={form.platz_typ}
          onWertChange={(platz_typ) => onChange({ platz_typ })}
          optionen={TYPEN.map(({ typ, icon }) => ({
            value: typ,
            label: t(`platzTypen.${typ}`),
            beschreibung: t(`platzTypBeschreibung.${typ}`),
            icon,
          }))}
        />
      </div>
      <Abschnitt titel={t('prosCons')}>
        <Punkte art="pros" punkte={form.pros} onChange={(pros) => onChange({ pros })} />
        <Punkte art="cons" punkte={form.cons} onChange={(cons) => onChange({ cons })} />
      </Abschnitt>
    </div>
  )
}

function Punkte({
  art,
  punkte,
  onChange,
}: {
  art: 'pros' | 'cons'
  punkte: string[]
  onChange: (punkte: string[]) => void
}) {
  const t = useTranslations('campingplaetze.edit')
  const Icon = art === 'pros' ? CirclePlus : CircleMinus
  return (
    <div className="space-y-2">
      <h5 className="text-sm font-medium">{t(art)}</h5>
      {punkte.map((punkt, i) => (
        <div key={i} className="flex items-center gap-2">
          <Icon
            className={art === 'pros' ? 'h-5 w-5 shrink-0 text-brand-heading' : 'h-5 w-5 shrink-0 text-accent-orange'}
            aria-hidden
          />
          <Input
            value={punkt}
            aria-label={t(`${art}Punkt`, { nr: i + 1 })}
            placeholder={t(`${art}Beispiel`)}
            onChange={(e) => onChange(punkte.map((p, j) => (j === i ? e.target.value : p)))}
          />
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-11 w-11 shrink-0 text-muted-foreground"
            aria-label={t(`${art}Entfernen`, { nr: i + 1 })}
            onClick={() => {
              const rest = punkte.filter((_, j) => j !== i)
              onChange(rest.length > 0 ? rest : [''])
            }}
          >
            <X className="h-4 w-4" />
          </Button>
        </div>
      ))}
      <Button type="button" variant="ghost" className="-ml-2 h-11 px-2" onClick={() => onChange([...punkte, ''])}>
        <Plus className="mr-1.5 h-4 w-4" aria-hidden />
        {t('punktHinzufuegen')}
      </Button>
    </div>
  )
}
