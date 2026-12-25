'use client'

import { useTranslations } from 'next-intl'
import { ConfigPageLayout } from '@/components/config-page-layout'
import { EinstellungsGruppe, EinstellungsZeile } from '@/components/einstellungen/einstellungs-gruppe'
import { FarbschemaAuswahl } from '@/components/einstellungen/farbschema-auswahl'
import { Switch } from '@/components/ui/switch'
import { useGeraeteSchalter } from '@/hooks/use-geraete-schalter'

export default function DarstellungPage() {
  const [weatherHints, setWeatherHints] = useGeraeteSchalter('wetterPackhinweise')
  const [gepacktesAusblenden, setGepacktesAusblenden] = useGeraeteSchalter('gepacktesAusblenden')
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
