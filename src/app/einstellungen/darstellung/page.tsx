'use client'

import { ConfigPageLayout } from '@/components/config-page-layout'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { ThemeToggle } from '@/components/theme-toggle'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { useWeatherHintsPref } from '@/hooks/use-weather-hints-pref'

export default function DarstellungPage() {
  const [weatherHints, setWeatherHints] = useWeatherHintsPref()
  return (
    <ConfigPageLayout requireConfig={false}>
      <Card className="min-w-0 overflow-hidden">
        <CardHeader>
          <CardTitle>Darstellung</CardTitle>
        </CardHeader>
        <CardContent className="space-y-6">
          <ThemeToggle className="max-w-xs" />
          <div className="flex items-start justify-between gap-4 max-w-2xl">
            <div className="space-y-0.5">
              <Label htmlFor="weather-hints">Packhinweise zum Wetter</Label>
              <p className="text-xs text-muted-foreground">
                Hinweise wie „Regenkleidung einpacken“ unter Vorhersage und Klimamittel im
                Urlaubsdetail. Gilt für dieses Gerät.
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
