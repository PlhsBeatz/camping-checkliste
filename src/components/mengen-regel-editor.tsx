'use client'

import { useCallback, useRef } from 'react'
import { useTranslations } from 'next-intl'
import { Minus, Plus, Trash2 } from 'lucide-react'
import { HakenZeile, SegmentZeile } from '@/components/auswahl-felder'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { formatNumber } from '@/lib/i18n/format'
import {
  ersteStufeAbTage,
  istRechenRegel,
  kindWeichtAb,
  mengenSchritt,
  mitKinderwerten,
  neueRegel,
  RECHENARTEN,
  rechenWerte,
  VORSCHAU_TAGE,
  zerlegeMenge,
  type Rechenart,
  type RechenRegel,
  type RechenZeile,
} from '@/lib/mengen-regel-form'
import type { MengenRegel, SchwellwertStufe } from '@/lib/packing-quantity'
import { cn } from '@/lib/utils'

const ZEILEN: RechenZeile[] = ['grund', 'reserve', 'max']

/** Dieselben Zeichen stehen in den Zeilen und in den Balken. */
const MARKE: Record<RechenZeile, string> = {
  grund: 'bg-primary dark:bg-[hsl(var(--brand-green-heading))]',
  reserve: 'bg-[hsl(var(--brand-green-soft))]',
  max: 'border-2 border-dashed border-muted-foreground',
}

function useZeilenText() {
  const t = useTranslations('equipment.regelEditor')
  return useCallback(
    (regel: RechenRegel, zeile: RechenZeile, kind: boolean): string => {
      const werte = rechenWerte(regel, kind)
      if (zeile === 'reserve') return werte.reserve ? t('zeileReserve', { menge: formatNumber(werte.reserve) }) : t('ohneReserve')
      if (zeile === 'max') return werte.max == null ? t('ohneMax') : t('zeileMax', { menge: formatNumber(werte.max) })
      return t(`zeileGrund.${regel.typ}`, { menge: formatNumber(werte.grund) })
    },
    [t]
  )
}

/** Regel in einem Satz für die Übersicht: „1 pro Tag, + 2 Reserve, höchstens 16“. */
export function useMengenRegelText() {
  const t = useTranslations('equipment.regelEditor')
  const zeilenText = useZeilenText()
  return useCallback(
    (regel: MengenRegel): string => {
      if (regel.typ === 'fest') return t('stueck', { count: regel.anzahl })
      if (!istRechenRegel(regel)) {
        const ab = ersteStufeAbTage(regel.stufen)
        return ab == null ? t('stufenLeer') : t('stufenAb', { tage: ab })
      }
      const werte = rechenWerte(regel, false)
      return ZEILEN.filter((z) => z === 'grund' || (z === 'reserve' ? werte.reserve > 0 : werte.max != null))
        .map((z) => zeilenText(regel, z, false))
        .join(', ')
    },
    [t, zeilenText]
  )
}

interface MengenRegelEditorProps {
  idPrefix: string
  /** Aktuelle Regel; `null` = feste Menge aus `anzahl` */
  value: MengenRegel | null
  onChange: (value: MengenRegel | null) => void
  anzahl: string
  onAnzahlChange: (anzahl: string) => void
  /** Pauschal gepackt: Eigene Werte für Kinder ergeben keinen Sinn, gespeicherte bleiben erhalten. */
  ohneKinder?: boolean
  /** Fest Installiertes: immer eine feste Anzahl. */
  nurFest?: boolean
}

/**
 * Menge eines Gegenstands: fest oder nach Reisedauer. Jede Zeile liest sich für sich
 * („+ 2 Reserve“), die Balken zeigen, was bei welcher Reisedauer herauskommt (#572).
 */
export function MengenRegelEditor({
  idPrefix,
  value,
  onChange,
  anzahl,
  onAnzahlChange,
  ohneKinder = false,
  nurFest = false,
}: MengenRegelEditorProps) {
  const t = useTranslations('equipment.regelEditor')
  // Beim Hin- und Herschalten bleiben die Werte der anderen Rechenart erhalten
  const gemerkt = useRef<Partial<Record<Rechenart, MengenRegel>>>({})
  const letzteArt = useRef<Rechenart>('pro_tag')

  const dynamisch = value && value.typ !== 'fest' && !nurFest ? value : null
  const kinder = !!value?.kind && !ohneKinder && !nurFest

  const wechsle = (art: Rechenart | null) => {
    if (dynamisch) {
      gemerkt.current[dynamisch.typ as Rechenart] = dynamisch
      letzteArt.current = dynamisch.typ as Rechenart
    }
    if (!art) {
      onChange(null)
      return
    }
    const next = gemerkt.current[art] ?? neueRegel(art)
    onChange(value?.kind ? mitKinderwerten(next, true) : next)
  }

  const setzeKinder = (an: boolean) => {
    if (dynamisch) {
      onChange(mitKinderwerten(dynamisch, an))
      return
    }
    // Feste Menge: Nur mit Kinderwert wird daraus eine Regel, sonst genügt die Anzahl
    onChange(an ? mitKinderwerten({ typ: 'fest', anzahl: parseInt(anzahl) || 1 }, true) : null)
  }

  const personen = kinder ? [false, true] : [false]

  return (
    <div className="space-y-4">
      {!nurFest && (
        <SegmentZeile
          label={t('menge')}
          optionen={[
            { value: 'fest', label: t('feste') },
            { value: 'dauer', label: t('nachDauer') },
          ]}
          wert={dynamisch ? 'dauer' : 'fest'}
          onWertChange={(w) => wechsle(w === 'dauer' ? letzteArt.current : null)}
        />
      )}
      {dynamisch && (
        <SegmentZeile
          label={t('rechenart')}
          optionen={RECHENARTEN.map((art) => ({ value: art, label: t(`typ.${art}`) }))}
          wert={dynamisch.typ as Rechenart}
          onWertChange={wechsle}
        />
      )}

      {!dynamisch && (
        <div className="flex flex-wrap gap-4">
          <ZahlFeld
            id={`${idPrefix}-anzahl`}
            label={t('anzahl')}
            value={value?.typ === 'fest' ? value.anzahl : anzahl}
            onChange={(n) =>
              value?.typ === 'fest' ? onChange({ ...value, anzahl: n }) : onAnzahlChange(String(n))
            }
          />
          {kinder && value?.typ === 'fest' && (
            <ZahlFeld
              id={`${idPrefix}-anzahl-kinder`}
              label={t('anzahlKinder')}
              value={value.kind?.anzahl ?? value.anzahl}
              onChange={(n) => onChange({ ...value, kind: { anzahl: n } })}
            />
          )}
        </div>
      )}
      {nurFest && <p className="text-sm text-muted-foreground">{t('nurFest')}</p>}

      {!ohneKinder && !nurFest && (
        <HakenZeile id={`${idPrefix}-kinder`} checked={kinder} onCheckedChange={setzeKinder}>
          {t('kinderAbweichend')}
        </HakenZeile>
      )}

      {dynamisch && (
        <div className={cn('grid gap-5', kinder && 'md:grid-cols-2')}>
          {personen.map((kind) => (
            <section key={String(kind)} className="min-w-0 space-y-2.5">
              {kinder && (
                <h4 className="text-sm font-semibold">{kind ? t('kinder') : t('erwachsene')}</h4>
              )}
              <div className={cn('grid gap-3', !kinder && 'md:grid-cols-2')}>
                {istRechenRegel(dynamisch) ? (
                  <RechenZeilen regel={dynamisch} kind={kind} onChange={onChange} mitPerson={kinder} />
                ) : (
                  <StufenFelder
                    stufen={(kind ? dynamisch.kind?.stufen : dynamisch.stufen) ?? []}
                    onChange={(stufen) =>
                      onChange(kind ? { ...dynamisch, kind: { stufen } } : { ...dynamisch, stufen })
                    }
                  />
                )}
                <MengenBalken regel={dynamisch} kind={kind} kinder={kinder} />
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  )
}

function RechenZeilen({
  regel,
  kind,
  onChange,
  mitPerson,
}: {
  regel: RechenRegel
  kind: boolean
  onChange: (regel: MengenRegel) => void
  mitPerson: boolean
}) {
  const t = useTranslations('equipment.regelEditor')
  const zeilenText = useZeilenText()
  return (
    <div className="space-y-2">
      {ZEILEN.map((zeile) => {
        const name = mitPerson
          ? t('zeileFuer', { zeile: t(`zeile.${zeile}`), person: kind ? t('kinder') : t('erwachsene') })
          : t(`zeile.${zeile}`)
        const knopf = (richtung: 1 | -1) => {
          const Symbol = richtung > 0 ? Plus : Minus
          return (
            <button
              type="button"
              onClick={() => onChange(mengenSchritt(regel, zeile, richtung, kind))}
              aria-label={richtung > 0 ? t('erhoehen', { name }) : t('verringern', { name })}
              className="flex w-12 shrink-0 items-center justify-center bg-brand-muted transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
            >
              <Symbol className="h-4 w-4" aria-hidden />
            </button>
          )
        }
        return (
          <div
            key={zeile}
            role="group"
            aria-label={name}
            className="flex min-h-12 overflow-hidden rounded-lg border border-border bg-card"
          >
            {knopf(-1)}
            <div className="flex min-w-0 flex-1 items-center justify-center gap-2 px-2 py-1 text-center">
              <span className={cn('h-3 w-3 shrink-0 rounded-sm', MARKE[zeile])} aria-hidden />
              <span className="min-w-0 leading-tight" aria-live="polite">
                <span className="block font-semibold">{zeilenText(regel, zeile, kind)}</span>
                {kind && !kindWeichtAb(regel, zeile) && (
                  <span className="block text-xs text-muted-foreground">{t('wieErwachsene')}</span>
                )}
              </span>
            </div>
            {knopf(1)}
          </div>
        )
      })}
    </div>
  )
}

function StufenFelder({
  stufen,
  onChange,
}: {
  stufen: SchwellwertStufe[]
  onChange: (stufen: SchwellwertStufe[]) => void
}) {
  const t = useTranslations('equipment.regelEditor')
  const setze = (index: number, patch: Partial<SchwellwertStufe>) =>
    onChange(stufen.map((s, i) => (i === index ? { ...s, ...patch } : s)))
  return (
    <div className="space-y-2">
      {stufen.map((stufe, i) => (
        <div key={i} className="flex min-h-11 items-center gap-2 text-sm">
          <span>{t('ab')}</span>
          <ZahlFeld label={t('stufeTage', { nr: i + 1 })} nurAnsage value={stufe.abTage} onChange={(abTage) => setze(i, { abTage })} />
          <span>{t('tagen')}</span>
          <ZahlFeld label={t('stufeMenge', { nr: i + 1 })} nurAnsage value={stufe.menge} onChange={(menge) => setze(i, { menge })} />
          <span>{t('stueckWort')}</span>
          {stufen.length > 1 && (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="ml-auto h-11 w-11 text-muted-foreground"
              aria-label={t('stufeEntfernen', { nr: i + 1 })}
              onClick={() => onChange(stufen.filter((_, j) => j !== i))}
            >
              <Trash2 className="h-4 w-4" />
            </Button>
          )}
        </div>
      ))}
      <Button
        type="button"
        variant="outline"
        className="h-11"
        onClick={() => {
          const letzte = stufen[stufen.length - 1]
          onChange([...stufen, { abTage: (letzte?.abTage ?? 0) + 7, menge: (letzte?.menge ?? 0) + 1 }])
        }}
      >
        <Plus className="mr-1.5 h-4 w-4" />
        {t('stufeHinzufuegen')}
      </Button>
    </div>
  )
}

function MengenBalken({ regel, kind, kinder }: { regel: MengenRegel; kind: boolean; kinder: boolean }) {
  const t = useTranslations('equipment.regelEditor')
  const zeilen = VORSCHAU_TAGE.map((tage) => ({ tage, ...zerlegeMenge(regel, tage, kind) }))
  // Erwachsene und Kinder im gleichen Maßstab, damit die Balken vergleichbar sind
  const breiteste = Math.max(
    1,
    ...(kinder ? [false, true] : [false]).flatMap((k) =>
      VORSCHAU_TAGE.map((tage) => {
        const a = zerlegeMenge(regel, tage, k)
        return a.gesamt + a.abgeschnitten
      })
    )
  )
  const teil = (menge: number, klasse: string) =>
    menge > 0 && (
      <span
        className={cn('shrink-0 rounded-[3px] transition-[width] duration-[250ms] motion-reduce:transition-none', klasse)}
        style={{ width: `${(menge / breiteste) * 94}%` }}
      />
    )
  return (
    <div className="space-y-2 rounded-lg bg-brand-muted px-3.5 py-3">
      <div className="text-sm font-semibold">{t('vorschau')}</div>
      <dl className="space-y-1.5">
        {zeilen.map((z) => (
          <div key={z.tage} className="grid grid-cols-[3.75rem_minmax(0,1fr)_2rem] items-center gap-2 text-sm">
            <dt>{t('tage', { count: z.tage })}</dt>
            <span className="flex h-4 gap-0.5" aria-hidden>
              {teil(z.grund, MARKE.grund)}
              {teil(z.reserve, MARKE.reserve)}
              {teil(z.abgeschnitten, 'border border-dashed border-muted-foreground')}
            </span>
            <dd className="text-right font-semibold tabular-nums">{formatNumber(z.gesamt)}</dd>
          </div>
        ))}
      </dl>
    </div>
  )
}

function ZahlFeld({
  id,
  label,
  nurAnsage = false,
  value,
  onChange,
}: {
  id?: string
  label: string
  /** Beschriftung nur für Screenreader, der sichtbare Satz steht daneben */
  nurAnsage?: boolean
  value: number | string
  onChange: (n: number) => void
}) {
  const feld = (
    <Input
      id={id}
      type="number"
      inputMode="numeric"
      min={0}
      aria-label={nurAnsage ? label : undefined}
      // 0 beim Leeren ohne Ziffer zeigen, damit sich eine neue Zahl direkt eintippen lässt
      value={Number(value) === 0 ? '' : value}
      placeholder="0"
      onChange={(e) => onChange(Math.max(0, parseInt(e.target.value, 10) || 0))}
      className={nurAnsage ? 'h-11 w-16 px-1 text-center' : 'w-32'}
    />
  )
  if (nurAnsage) return feld
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-sm font-medium">
        {label}
      </label>
      {feld}
    </div>
  )
}
