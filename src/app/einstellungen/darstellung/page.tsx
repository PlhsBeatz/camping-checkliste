'use client'

import { useTranslations } from 'next-intl'
import { ConfigPageLayout } from '@/components/config-page-layout'
import { EinstellungsGruppe, EinstellungsZeile } from '@/components/einstellungen/einstellungs-gruppe'
import { FarbschemaAuswahl } from '@/components/einstellungen/farbschema-auswahl'
import { Switch } from '@/components/ui/switch'
import { useWeatherHintsPref } from '@/hooks/use-weather-hints-pref'

export default function DarstellungPage() {
  const [weatherHints, setWeatherHints] = useWeatherHintsPref()
  const t = useTranslations('einstellungen.darstellung')
  return (
    <ConfigPageLayout requireConfig={false}>
      <div className="space-y-4">
        <p className="max-w-2xl text-sm text-muted-foreground">{t('geraet')}</p>
        <EinstellungsGruppe titel={t('gruppen.erscheinungsbild')}>
          <EinstellungsZeile breit label={t('farbschema')} text={t('farbschemaText')}>
            {({ labelId, textId }) => (
              <FarbschemaAuswahl aria-labelledby={labelId} aria-describedby={textId} />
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
