'use client'

import { useTranslations } from 'next-intl'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { useReiseModusContext } from '@/components/reise-modus-provider'
import { formatDateTime, formatNumber } from '@/lib/i18n/format'

const UHRZEIT: Intl.DateTimeFormatOptions = { hour: '2-digit', minute: '2-digit', second: '2-digit' }

/** Live-Anzeige der Rast-Erkennung: Was liefert das Gerät, und woran scheitert ein Vorschlag? (#215) */
export function RastDiagnose() {
  const t = useTranslations('standort.diagnose')
  const { enabled, gpsError, isTravelContext, messung, halt, strecken, rastGrund } = useReiseModusContext()

  const standort =
    rastGrund === 'verweigert' ? 'verweigert' : !enabled ? 'aus' : gpsError ? 'fehler' : 'an'
  const zeilen: Array<[string, string]> = [
    [t('reisetag'), isTravelContext ? t('ja') : t('nein')],
    [t('standort'), t(`standortStatus.${standort}`)],
    [t('messung'), messung.t != null ? formatDateTime(new Date(messung.t), UHRZEIT) : t('unbekannt')],
    [
      t('genauigkeit'),
      messung.genauigkeitM != null
        ? t('genauigkeitWert', { meter: formatNumber(Math.round(messung.genauigkeitM)) })
        : t('unbekannt'),
    ],
    [
      t('tempo'),
      messung.t == null
        ? t('unbekannt')
        : messung.tempo != null
          ? t('tempoWert', { kmh: formatNumber(Math.round(messung.tempo * 3.6)) })
          : t('tempoFehlt'),
    ],
    [t('strecke'), t('streckeWert', { geladen: strecken.geladen, gesamt: strecken.gesamt })],
    [
      t('halt'),
      halt?.bestaetigt ? t('haltSeit', { zeit: formatDateTime(new Date(halt.seit), UHRZEIT) }) : t('nein'),
    ],
  ]

  return (
    <Card className="min-w-0 overflow-hidden">
      <CardHeader>
        <CardTitle>{t('title')}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-sm text-muted-foreground">{t('intro')}</p>
        <dl className="divide-y divide-border text-sm">
          {zeilen.map(([name, wert]) => (
            <div key={name} className="flex justify-between gap-4 py-2">
              <dt className="text-muted-foreground">{name}</dt>
              <dd className="text-right font-medium">{wert}</dd>
            </div>
          ))}
        </dl>
        <p className="rounded-lg bg-brand-muted p-3 text-sm text-brand-heading">
          <span className="font-medium">{t('status')}</span>
          {': '}
          {t(`grund.${rastGrund}`)}
        </p>
      </CardContent>
    </Card>
  )
}
