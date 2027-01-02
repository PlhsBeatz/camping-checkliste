'use client'

import { useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { BellRing } from 'lucide-react'
import { AuswahlListe } from '@/components/auswahl-felder'
import { Button } from '@/components/ui/button'
import { CalendarDatePicker } from '@/components/ui/calendar-date-picker'
import { ResponsiveModal } from '@/components/ui/responsive-modal'
import { apiFehlertext } from '@/lib/api-fehlertext'
import type { ApiResponse } from '@/lib/api-types'
import { addCalendarDays } from '@/lib/app-timezone'
import type { Vacation } from '@/lib/db/types'
import type { Faelligkeit } from '@/lib/db/wartung'
import { spaeterMoeglichkeiten, type SpaeterArt } from '@/lib/wartung-termin'
import { tagMitWochentag, tagMonatJahr, WARTUNG_DIALOG } from './termin-format'

/** „Später erinnern“: Der Termin bleibt, nur die Meldung kommt später. */
export function SpaeterDialog({
  termin,
  urlaube,
  heute,
  onClose,
  onGespeichert,
}: {
  termin: Faelligkeit | null
  urlaube: readonly Vacation[]
  heute: string
  onClose: () => void
  onGespeichert: (termin: Faelligkeit, ab: string) => void
}) {
  const t = useTranslations('wartung.spaeter')
  const tCommon = useTranslations('common')
  const [art, setArt] = useState<SpaeterArt | 'anderer' | null>(null)
  const [tag, setTag] = useState('')
  const [speichert, setSpeichert] = useState(false)
  const [fehler, setFehler] = useState<string | null>(null)

  useEffect(() => {
    setArt(null)
    setTag('')
    setFehler(null)
  }, [termin])

  const moeglich = termin ? spaeterMoeglichkeiten(termin, urlaube, heute) : null
  const gewaehlt = art ?? moeglich?.optionen[0]?.art ?? 'anderer'
  const ab = gewaehlt === 'anderer' ? tag : (moeglich?.optionen.find((o) => o.art === gewaehlt)?.datum ?? '')

  const speichern = async () => {
    if (!termin || !ab) return
    setSpeichert(true)
    setFehler(null)
    try {
      const res = await fetch(`/api/faelligkeiten/${termin.id}/erinnern`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ab }),
      })
      const json = (await res.json()) as ApiResponse<{ ab: string }>
      if (!res.ok || !json.success || !json.data) {
        setFehler(apiFehlertext(json) ?? tCommon('saveFailed'))
        return
      }
      onGespeichert(termin, json.data.ab)
      onClose()
    } catch {
      setFehler(tCommon('networkError'))
    } finally {
      setSpeichert(false)
    }
  }

  return (
    <ResponsiveModal
      open={moeglich != null}
      onOpenChange={(o) => !o && onClose()}
      title={t('title')}
      contentClassName={WARTUNG_DIALOG}
      description={
        termin?.naechste_faelligkeit ? t('intro', { datum: tagMonatJahr(termin.naechste_faelligkeit) }) : undefined
      }
    >
      {moeglich && (
        <div className="space-y-4">
          {termin?.sicherheitsrelevant && (
            <p className="text-sm text-accent-orange">
              {t('grenzeSicherheit', { datum: tagMitWochentag(moeglich.bis) })}
            </p>
          )}
          <AuswahlListe
            label={t('label')}
            optionen={[
              ...moeglich.optionen.map((o) => ({
                value: o.art as SpaeterArt | 'anderer',
                label: t(`art.${o.art}`),
                beschreibung: tagMitWochentag(o.datum),
              })),
              { value: 'anderer' as const, label: t('art.anderer'), beschreibung: t('selbst') },
            ]}
            wert={gewaehlt}
            onWertChange={setArt}
          />
          {gewaehlt === 'anderer' && (
            <CalendarDatePicker
              value={tag}
              onChange={setTag}
              minDate={addCalendarDays(heute, 1)}
              maxDate={moeglich.bis}
              placeholder={tCommon('pickDate')}
              dialogTitle={tCommon('pickDate')}
            />
          )}
          {fehler && <p className="text-sm text-destructive">{fehler}</p>}
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button variant="outline" className="h-11" onClick={onClose}>
              {tCommon('cancel')}
            </Button>
            <Button className="h-11" disabled={!ab || speichert} onClick={() => void speichern()}>
              <BellRing className="mr-1.5 h-4 w-4" aria-hidden />
              {t('speichern')}
            </Button>
          </div>
        </div>
      )}
    </ResponsiveModal>
  )
}
