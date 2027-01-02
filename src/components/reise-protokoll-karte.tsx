'use client'

import { useCallback, useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { toast } from 'sonner'
import { meldeErfolg } from '@/lib/meldung'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { Switch } from '@/components/ui/switch'
import { EinstellungsGruppe, EinstellungsZeile } from '@/components/einstellungen/einstellungs-gruppe'
import { useReiseModusContext } from '@/components/reise-modus-provider'
import { formatAppVersionDisplay } from '@/lib/app-version'
import { formatDate, formatNumber } from '@/lib/i18n/format'
import { protokollDatei } from '@/lib/reise-protokoll'
import {
  leseProtokoll,
  loescheProtokoll,
  protokollAn,
  protokollUmfang,
  setzeProtokollAn,
} from '@/lib/reise-protokoll-speicher'

const AKTUALISIEREN_MS = 10_000

/** Reiseprotokoll der Rast-Erkennung: ein/aus, Stelle markieren, als Datei speichern, löschen (#215) */
export function ReiseProtokollKarte() {
  const t = useTranslations('standort.protokoll')
  const tc = useTranslations('common')
  const { protokollMarkieren } = useReiseModusContext()
  const [an, setAn] = useState(true)
  const [umfang, setUmfang] = useState<{ anzahl: number; seit: number | null } | null>(null)
  const [loeschenOffen, setLoeschenOffen] = useState(false)

  const laden = useCallback(() => {
    protokollUmfang().then(setUmfang, () => setUmfang({ anzahl: 0, seit: null }))
  }, [])

  useEffect(() => {
    setAn(protokollAn())
    laden()
    const timer = window.setInterval(laden, AKTUALISIEREN_MS)
    return () => window.clearInterval(timer)
  }, [laden])

  const umschalten = (neu: boolean) => {
    setzeProtokollAn(neu)
    setAn(neu)
  }

  const markieren = async () => {
    await protokollMarkieren()
    laden()
    meldeErfolg(t('markiert'))
  }

  const speichern = async () => {
    try {
      const jetzt = new Date().toISOString()
      const inhalt = protokollDatei(await leseProtokoll(), {
        app: formatAppVersionDisplay(),
        geraet: navigator.userAgent,
        zeitzone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        exportiert: jetzt,
      })
      const url = URL.createObjectURL(new Blob([inhalt], { type: 'application/json;charset=utf-8' }))
      const a = document.createElement('a')
      a.href = url
      a.download = `reiseprotokoll-${jetzt.slice(0, 10)}.json`
      a.click()
      window.setTimeout(() => URL.revokeObjectURL(url), 10_000)
    } catch {
      toast.error(t('speichernFehler'))
    }
  }

  const loeschen = async () => {
    try {
      await loescheProtokoll()
      meldeErfolg(t('geloescht'), { symbol: 'geloescht' })
    } catch {
      toast.error(tc('deleteFailed'))
    }
    laden()
  }

  const leer = !umfang || umfang.anzahl === 0

  return (
    <>
      <EinstellungsGruppe titel={t('title')}>
        <EinstellungsZeile label={t('an')} text={t('anText')}>
          {({ id, textId }) => (
            <Switch id={id} aria-describedby={textId} checked={an} onCheckedChange={umschalten} />
          )}
        </EinstellungsZeile>
        <EinstellungsZeile label={t('markieren')} text={t('markierenText')} breit>
          {({ textId }) => (
            <Button variant="outline" disabled={!an} aria-describedby={textId} onClick={() => void markieren()}>
              {t('markierenKnopf')}
            </Button>
          )}
        </EinstellungsZeile>
        <EinstellungsZeile
          label={t('datei')}
          text={
            umfang?.seit != null
              ? t('umfang', { n: umfang.anzahl, anzahl: formatNumber(umfang.anzahl), seit: formatDate(new Date(umfang.seit)) })
              : t('leer')
          }
          breit
        >
          {({ textId }) => (
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" disabled={leer} aria-describedby={textId} onClick={() => void speichern()}>
                {t('speichern')}
              </Button>
              <Button variant="ghost" disabled={leer} onClick={() => setLoeschenOffen(true)}>
                {t('loeschen')}
              </Button>
            </div>
          )}
        </EinstellungsZeile>
      </EinstellungsGruppe>
      <ConfirmDialog
        open={loeschenOffen}
        onOpenChange={setLoeschenOffen}
        title={t('loeschenTitel')}
        description={t('loeschenText')}
        onConfirm={() => void loeschen()}
      />
    </>
  )
}
