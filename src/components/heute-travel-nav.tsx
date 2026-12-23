'use client'

import { useState } from 'react'
import { ExternalLink } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import type { HubTravelNav } from '@/lib/hub-travel-nav'
import { openHeuteTravelNav } from '@/lib/open-heute-travel-nav'
import { BrandIconWell } from '@/components/brand-icon-well'

export function HeuteTravelNav({ nav }: { nav: HubTravelNav }) {
  const t = useTranslations('heute.travel')
  const [opening, setOpening] = useState<'google' | 'adac' | null>(null)

  const open = async (provider: 'google' | 'adac') => {
    setOpening(provider)
    try {
      await openHeuteTravelNav(nav, provider)
    } finally {
      setOpening(null)
    }
  }

  return (
    <Card>
      <CardContent className="p-3 flex flex-col gap-3 sm:max-xl:flex-row sm:max-xl:items-center sm:max-xl:justify-between">
        <div className="flex items-start gap-3 min-w-0">
          <BrandIconWell icon="directions" className="mt-0.5" />
          <div className="min-w-0">
            <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
              {t('label')}
            </p>
            <p className="font-medium text-sm text-brand-heading leading-snug truncate">
              {nav.label}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-1.5 pl-11 sm:max-xl:shrink-0 sm:max-xl:pl-0">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-8 text-xs"
            disabled={opening !== null}
            aria-label={t('googleAria', { ziel: nav.segment.to.label })}
            onClick={() => void open('google')}
          >
            <ExternalLink className="h-3 w-3 mr-1" />
            {t('googleMaps')}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-8 text-xs"
            disabled={opening !== null}
            aria-label={t('adacAria', { ziel: nav.segment.to.label })}
            onClick={() => void open('adac')}
          >
            <ExternalLink className="h-3 w-3 mr-1" />
            {t('adac')}
          </Button>
        </div>
      </CardContent>
    </Card>
  )
}
