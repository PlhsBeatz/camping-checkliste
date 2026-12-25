'use client'

import { useTranslations } from 'next-intl'
import { CalendarDays, ListChecks, Sun } from 'lucide-react'
import { ConfigPageLayout } from '@/components/config-page-layout'
import { EinstellungsGruppe, EinstellungsZeile } from '@/components/einstellungen/einstellungs-gruppe'
import { FarbschemaAuswahl } from '@/components/einstellungen/farbschema-auswahl'
import { SegmentAuswahl } from '@/components/einstellungen/segment-auswahl'
import { Switch } from '@/components/ui/switch'
import { useGeraeteSchalter } from '@/hooks/use-geraete-schalter'
import { useStartseite } from '@/hooks/use-startseite'

export default function DarstellungPage() {
  const [weatherHints, setWeatherHints] = useGeraeteSchalter('wetterPackhinweise')
  const [gepacktesAusblenden, setGepacktesAusblenden] = useGeraeteSchalter('gepacktesAusblenden')
  const [startseite, setStartseite] = useStartseite()
  const t = useTranslations('einstellungen.darstellung')
  return (
    <ConfigPageLayout requireConfig={false}>
      <div className="space-y-4">
        <p className="max-w-2xl text-sm text-muted-foreground">{t('geraet')}</p>
        <EinstellungsGruppe titel={t('gruppen.allgemein')}>
          <EinstellungsZeile breit label={t('startseite')} text={t('startseiteText')}>
            {({ labelId, textId }) => (
              <SegmentAuswahl
                aria-labelledby={labelId}
                aria-describedby={textId}
                optionen={[
                  { value: 'heute', label: t('startseiten.heute'), icon: Sun },
                  { value: 'urlaube', label: t('startseiten.urlaube'), icon: CalendarDays },
                  { value: 'packliste', label: t('startseiten.packliste'), icon: ListChecks },
                ]}
                wert={startseite}
                onWertChange={setStartseite}
              />
            )}
          </EinstellungsZeile>
        </EinstellungsGruppe>
        <EinstellungsGruppe titel={t('gruppen.erscheinungsbild')}>
          <EinstellungsZeile breit label={t('farbschema')} text={t('farbschemaText')}>
            {({ labelId, textId }) => (
              <FarbschemaAuswahl aria-labelledby={labelId} aria-describedby={textId} />
            )}
          </EinstellungsZeile>
        </EinstellungsGruppe>
        <EinstellungsGruppe titel={t('gruppen.packliste')}>
          <EinstellungsZeile label={t('gepacktesAusblenden')} text={t('gepacktesAusblendenText')}>
            {({ id, textId }) => (
              <Switch
                id={id}
                aria-describedby={textId}
                checked={gepacktesAusblenden}
                onCheckedChange={setGepacktesAusblenden}
              />
            )}
          </EinstellungsZeile>
        </EinstellungsGruppe>
        <EinstellungsGruppe titel={t('gruppen.urlaube')}>
          <EinstellungsZeile label={t('weatherHints')} text={t('weatherHintsText')}>
            {({ id, textId }) => (
              <Switch
                id={id}
                aria-describedby={textId}
                checked={weatherHints}
                onCheckedChange={setWeatherHints}
              />
            )}
          </EinstellungsZeile>
        </EinstellungsGruppe>
      </div>
    </ConfigPageLayout>
  )
}
