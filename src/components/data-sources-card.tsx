import { ExternalLink } from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'

type Source = {
  name: string
  href: string
  usage: string
  license: { label: string; href: string }
  note?: string
}

const SOURCES: Source[] = [
  {
    name: 'Open-Meteo',
    href: 'https://open-meteo.com/',
    usage: 'Wettervorhersage und Klimamittel an den Campingplätzen',
    license: { label: 'CC BY 4.0', href: 'https://creativecommons.org/licenses/by/4.0/' },
    note:
      'Daten aufbereitet (gekürzt, gerundet, Pack-Hinweise abgeleitet). Klimamittel auf Basis der ERA5-Reanalyse des Copernicus Climate Change Service (C3S).',
  },
  {
    name: 'OpenStreetMap',
    href: 'https://www.openstreetmap.org/copyright',
    usage: 'Kartendaten der Übersichtskarten (Kacheln über FOSSGIS / openstreetmap.de)',
    license: { label: 'ODbL', href: 'https://opendatacommons.org/licenses/odbl/' },
  },
]

/** Quellen- und Lizenzangaben externer Daten (Einstellungen → Infos). */
export function DataSourcesCard() {
  return (
    <Card className="min-w-0 overflow-hidden">
      <CardHeader>
        <CardTitle>Datenquellen &amp; Lizenzen</CardTitle>
      </CardHeader>
      <CardContent>
        <ul className="divide-y divide-border">
          {SOURCES.map((s) => (
            <li key={s.name} className="space-y-1 py-3 first:pt-0 last:pb-0">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                <a
                  href={s.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-sm font-medium text-brand-heading hover:underline"
                >
                  {s.name}
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden />
                </a>
                <a
                  href={s.license.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-xs text-muted-foreground underline underline-offset-2"
                >
                  Lizenz: {s.license.label}
                </a>
              </div>
              <p className="text-sm text-muted-foreground">{s.usage}</p>
              {s.note && <p className="text-xs text-muted-foreground">{s.note}</p>}
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  )
}
