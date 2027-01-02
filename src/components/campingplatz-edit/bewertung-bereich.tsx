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
  X,
  type LucideIcon,
} from 'lucide-react'
import { useTranslations } from 'next-intl'
import { AuswahlListe, SchalterListe } from '@/components/auswahl-felder'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import type { CampingplatzFormular, PlatzTyp } from '@/lib/campingplatz-formular'
import { Abschnitt } from './abschnitt'

const TYPEN: { typ: PlatzTyp; icon: LucideIcon }[] = [
  { typ: 'Urlaubsplatz', icon: Caravan },
  { typ: 'Durchreise', icon: Moon },
  { typ: 'Stellplatz', icon: SquareParking },
]

export function BewertungBereich({
  form,
  onChange,
}: {
  form: CampingplatzFormular
  onChange: (felder: Partial<CampingplatzFormular>) => void
}) {
  const t = useTranslations('campingplaetze.edit')
  const tm = useTranslations('campingplaetze.merkliste')
  return (
    <div className="space-y-6">
      <div className="grid gap-4 md:grid-cols-2">
        <SchalterListe
          label={tm('titel')}
          schalter={[
            {
              label: tm('liebling.name'),
              beschreibung: tm('liebling.beschreibung'),
              icon: Star,
              checked: form.liebling,
              onCheckedChange: (liebling) => onChange({ liebling }),
            },
            {
              label: tm('ausblenden.name'),
              beschreibung: tm('ausblenden.beschreibung'),
              icon: EyeOff,
              checked: form.ausgeblendet,
              onCheckedChange: (ausgeblendet) => onChange({ ausgeblendet }),
            },
          ]}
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
