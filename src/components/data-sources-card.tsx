import { ExternalLink } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'

type Source = {
  /** Texte: messages/de.json → einstellungen.dataSources.<key> */
  key: 'openMeteo' | 'osm'
  name: string
  href: string
  license: { label: string; href: string }
  hasNote?: boolean
}

const SOURCES: Source[] = [
  {
    key: 'openMeteo',
    name: 'Open-Meteo',
    href: 'https://open-meteo.com/',
    license: { label: 'CC BY 4.0', href: 'https://creativecommons.org/licenses/by/4.0/' },
    hasNote: true,
  },
  {
    key: 'osm',
    name: 'OpenStreetMap',
    href: 'https://www.openstreetmap.org/copyright',
    license: { label: 'ODbL', href: 'https://opendatacommons.org/licenses/odbl/' },
  },
]

/** Quellen- und Lizenzangaben externer Daten (Einstellungen → Infos). */
export function DataSourcesCard() {
  const t = useTranslations('einstellungen.dataSources')
  return (
    <Card className="min-w-0 overflow-hidden">
      <CardHeader>
        <CardTitle>{t('title')}</CardTitle>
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
                  {t('license', { label: s.license.label })}
                </a>
              </div>
              <p className="text-sm text-muted-foreground">{t(`${s.key}.usage`)}</p>
              {s.hasNote && (
                <p className="text-xs text-muted-foreground">{t('openMeteo.note')}</p>
              )}
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  )
}
