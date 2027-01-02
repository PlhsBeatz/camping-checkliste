'use client'

import { useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { Check, Repeat } from 'lucide-react'
import { SegmentZeile } from '@/components/auswahl-felder'
import { Button } from '@/components/ui/button'
import { CalendarDatePicker } from '@/components/ui/calendar-date-picker'
import { Label } from '@/components/ui/label'
import { ResponsiveModal } from '@/components/ui/responsive-modal'
import { Textarea } from '@/components/ui/textarea'
import { apiFehlertext } from '@/lib/api-fehlertext'
import type { ApiResponse } from '@/lib/api-types'
import { addCalendarDays } from '@/lib/app-timezone'
import type { Faelligkeit } from '@/lib/db/wartung'
import { naechsterTermin } from '@/lib/wartung-termin'
import { tagMonatJahr, WARTUNG_DIALOG } from './termin-format'

type Wann = 'heute' | 'gestern' | 'anderer'

/** „Erledigt“: wann, was als Nächstes kommt und auf Wunsch eine Notiz */
export function ErledigtDialog({
  termin,
  heute,
  spaeterMoeglich,
  onSpaeter,
  onClose,
  onErledigt,
}: {
  termin: Faelligkeit | null
  heute: string
  spaeterMoeglich: boolean
  onSpaeter: () => void
  onClose: () => void
  onErledigt: (termin: Faelligkeit, naechster: string | null) => void
}) {
  const t = useTranslations('wartung.erledigt')
  const tCommon = useTranslations('common')
  const [wann, setWann] = useState<Wann>('heute')
  const [tag, setTag] = useState('')
  const [bezug, setBezug] = useState('')
  const [ablauf, setAblauf] = useState('')
  const [notiz, setNotiz] = useState('')
  const [speichert, setSpeichert] = useState(false)
  const [fehler, setFehler] = useState<string | null>(null)

  useEffect(() => {
    setWann('heute')
    setTag('')
    setBezug('')
    setAblauf('')
    setNotiz('')
    setFehler(null)
  }, [termin])

  if (!termin) return null

  const datum = wann === 'heute' ? heute : wann === 'gestern' ? addCalendarDays(heute, -1) : tag
  const altert = termin.typ === 'alter_anzeige'
  const einmalig = termin.typ === 'festes_datum'
  const mitDauer = altert && !!termin.intervall_einheit && !!termin.intervall_wert
  // Ohne eigene Angabe zählt beim Tauschen der Tag, an dem es gemacht wurde
  const neuerBezug = altert ? bezug || datum : ''
  const naechster = datum
    ? naechsterTermin({
        ...termin,
        letzte_erledigung_am: datum,
        ...(altert ? { bezug_datum: neuerBezug, gueltig_bis: ablauf || null } : {}),
        ...(einmalig ? { gueltig_bis: ablauf || null } : {}),
      })
    : null

  const speichern = async () => {
    if (!datum || (altert && !mitDauer && !ablauf)) {
      setFehler(t('datumFehlt'))
      return
    }
    setSpeichert(true)
    setFehler(null)
    try {
      const res = await fetch(`/api/faelligkeiten/${termin.id}/historie`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ereignis_typ: 'erledigt',
          datum,
          notiz: notiz.trim() || null,
          updateLetzteErledigung: true,
          ...(altert ? { bezug_datum: neuerBezug } : {}),
          ...(altert || einmalig ? { gueltig_bis: ablauf || null } : {}),
        }),
      })
      const json = (await res.json()) as ApiResponse<unknown>
      if (!res.ok || !json.success) {
        setFehler(apiFehlertext(json) ?? tCommon('saveFailed'))
        return
      }
      onErledigt(termin, naechster)
      onClose()
    } catch {
      setFehler(tCommon('networkError'))
    } finally {
      setSpeichert(false)
    }
  }

  return (
    <ResponsiveModal open onOpenChange={(o) => !o && onClose()} title={t('title', { name: termin.name })} contentClassName={WARTUNG_DIALOG}>
      <div className="space-y-5">
        <div className="space-y-2">
          <SegmentZeile
            label={t('wann')}
            optionen={[
              { value: 'heute', label: t('heute') },
              { value: 'gestern', label: t('gestern') },
              { value: 'anderer', label: t('anderer') },
            ]}
            wert={wann}
            onWertChange={setWann}
          />
          {wann === 'anderer' && (
            <CalendarDatePicker
              value={tag}
              onChange={setTag}
              maxDate={heute}
              placeholder={t('tagWaehlen')}
              dialogTitle={t('wann')}
            />
          )}
        </div>

        {mitDauer && (
          <div className="space-y-2">
            <Label>{t('bezug')}</Label>
            <CalendarDatePicker
              value={neuerBezug}
              onChange={setBezug}
              maxDate={heute}
              placeholder={tCommon('pickDate')}
              dialogTitle={t('bezug')}
            />
            <p className="text-sm text-muted-foreground">{t('bezugHinweis')}</p>
          </div>
        )}
        {(einmalig || (altert && !mitDauer)) && (
          <div className="space-y-2">
            <Label>{t(einmalig ? 'neuesDatum' : 'ablauf')}</Label>
            <CalendarDatePicker
              value={ablauf}
              onChange={setAblauf}
              minDate={addCalendarDays(heute, 1)}
              placeholder={einmalig ? t('neuesDatumWaehlen') : tCommon('pickDate')}
              dialogTitle={t(einmalig ? 'neuesDatum' : 'ablauf')}
            />
            {einmalig && !ablauf && <p className="text-sm text-muted-foreground">{t('ohneNeues')}</p>}
          </div>
        )}

        {naechster && (
          <div className="flex items-center gap-3 rounded-lg bg-brand-muted px-4 py-3" aria-live="polite">
            <Repeat className="h-5 w-5 shrink-0" aria-hidden />
            <div>
              <p className="text-sm text-muted-foreground">{t('naechstesMal')}</p>
              <p className="font-semibold text-brand-heading">{tagMonatJahr(naechster)}</p>
            </div>
          </div>
        )}

        <div className="space-y-2">
          <Label htmlFor="wartung-erledigt-notiz">{t('notiz')}</Label>
          <Textarea
            id="wartung-erledigt-notiz"
            value={notiz}
            onChange={(e) => setNotiz(e.target.value)}
            placeholder={t('notizPlatzhalter')}
            rows={2}
          />
        </div>

        {fehler && <p className="text-sm text-destructive">{fehler}</p>}

        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="outline" className="h-11" onClick={onClose}>
            {tCommon('cancel')}
          </Button>
          <Button className="h-11" disabled={speichert} onClick={() => void speichern()}>
            <Check className="mr-1.5 h-4 w-4" aria-hidden />
            {t('speichern')}
          </Button>
        </div>
        {spaeterMoeglich && (
          <Button variant="link" className="h-11 w-full text-brand-heading" onClick={onSpaeter}>
            {t('dochNicht')}
          </Button>
        )}
      </div>
    </ResponsiveModal>
  )
}
