'use client'

import { useTranslations } from 'next-intl'
import { ConfigPageLayout } from '@/components/config-page-layout'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { ThemeToggle } from '@/components/theme-toggle'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { useWeatherHintsPref } from '@/hooks/use-weather-hints-pref'

export default function DarstellungPage() {
  const [weatherHints, setWeatherHints] = useWeatherHintsPref()
  const t = useTranslations('einstellungen')
  return (
    <ConfigPageLayout requireConfig={false}>
      <Card className="min-w-0 overflow-hidden">
        <CardHeader>
          <CardTitle>{t('items.darstellung')}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-6">
          <ThemeToggle className="max-w-xs" />
          <div className="flex items-start justify-between gap-4 max-w-2xl">
            <div className="space-y-0.5">
              <Label htmlFor="weather-hints">{t('darstellung.weatherHints')}</Label>
              <p className="text-xs text-muted-foreground">
                {t('darstellung.weatherHintsText')}
              </p>
            </div>
            <Switch
              id="weather-hints"
              checked={weatherHints}
              onCheckedChange={setWeatherHints}
            />
          </div>
        </CardContent>
      </Card>
    </ConfigPageLayout>
  )
}
