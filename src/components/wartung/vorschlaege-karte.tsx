'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { EyeOff, Plus } from 'lucide-react'
import { BrandIconWell } from '@/components/brand-icon-well'
import { Button } from '@/components/ui/button'
import { TransportIcon } from '@/lib/transport-icons'
import type { TransportVehicle } from '@/lib/db/types'
import { vorschlagSchluessel, type FahrzeugVorschlaege, type VorschlagKey } from '@/lib/wartung-vorschlaege'
import { cn } from '@/lib/utils'
import { AbschnittTitel } from './termin-liste'

const ZUERST = 4

/** „Habt ihr daran schon gedacht?“: was je Fahrzeug üblich ist, aber noch nicht eingetragen */
export function VorschlaegeKarte({
  gruppen,
  ausgeblendet,
  onAnlegen,
  onAusgeblendet,
}: {
  gruppen: FahrzeugVorschlaege<TransportVehicle>[]
  ausgeblendet: readonly string[]
  onAnlegen: (fahrzeug: TransportVehicle, key: VorschlagKey) => void
  onAusgeblendet: (schluessel: string[]) => void
}) {
  const t = useTranslations('wartung.gedacht')
  const tv = useTranslations('wartung.vorschlag')
  const [waehltAus, setWaehltAus] = useState(false)
  const [alleBei, setAlleBei] = useState<readonly string[]>([])

  if (gruppen.length === 0 && !waehltAus) return null

  return (
    <section aria-labelledby="wartung-gedacht">
      <AbschnittTitel id="wartung-gedacht">{t('title')}</AbschnittTitel>
      <div className="divide-y divide-border overflow-hidden rounded-xl border border-subtle bg-card shadow-sm">
        {waehltAus && <p className="bg-brand-muted px-4 py-2.5 text-sm">{t('ausblendenHinweis')}</p>}
        {gruppen.map(({ fahrzeug, leer, vorschlaege }) => {
          const alle = waehltAus || alleBei.includes(fahrzeug.id) || vorschlaege.length <= ZUERST + 1
          const sichtbar = alle ? vorschlaege : vorschlaege.slice(0, ZUERST)
          return (
            <div key={fahrzeug.id} className="space-y-3 p-4">
              <div className="flex items-center gap-3">
                <BrandIconWell className={cn('h-10 w-10', leer && 'bg-[hsl(var(--accent-orange)/0.15)] text-accent-orange')}>
                  <TransportIcon icon={fahrzeug.icon} name={fahrzeug.name} className="text-current [&_svg]:h-5 [&_svg]:w-5" />
                </BrandIconWell>
                <div className="min-w-0">
                  <h3 className="truncate font-semibold text-brand-heading">{fahrzeug.name}</h3>
                  <p className={cn('text-sm', leer ? 'font-medium text-accent-orange' : 'text-muted-foreground')}>
                    {t(leer ? 'leer' : 'fehlt')}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                {sichtbar.map(({ key }) => (
                  <Button
                    key={key}
                    variant="outline"
                    className="h-11 max-w-full px-3"
                    aria-label={t(waehltAus ? 'ausblenden' : 'anlegen', {
                      name: tv(`${key}.kurz`),
                      fahrzeug: fahrzeug.name,
                    })}
                    onClick={() =>
                      waehltAus
                        ? onAusgeblendet([...ausgeblendet, vorschlagSchluessel(fahrzeug.id, key)])
                        : onAnlegen(fahrzeug, key)
                    }
                  >
                    {waehltAus ? (
                      <EyeOff className="mr-1.5 h-4 w-4" aria-hidden />
                    ) : (
                      <Plus className="mr-1.5 h-4 w-4" aria-hidden />
                    )}
                    <span className="truncate">{tv(`${key}.kurz`)}</span>
                  </Button>
                ))}
                {!alle && (
                  <Button
                    variant="ghost"
                    className="h-11 px-3 text-muted-foreground"
                    onClick={() => setAlleBei((ids) => [...ids, fahrzeug.id])}
                  >
                    {t('mehr', { count: vorschlaege.length - ZUERST })}
                  </Button>
                )}
              </div>
            </div>
          )
        })}
        <div className="flex flex-col">
          {waehltAus && ausgeblendet.length > 0 && (
            <Button variant="ghost" className="h-11 rounded-none text-muted-foreground" onClick={() => onAusgeblendet([])}>
              {t('wiederZeigen', { count: ausgeblendet.length })}
            </Button>
          )}
          <Button
            variant="ghost"
            className="h-11 rounded-none text-muted-foreground"
            onClick={() => setWaehltAus((w) => !w)}
          >
            {t(waehltAus ? 'fertig' : 'ausblendenStart')}
          </Button>
        </div>
      </div>
    </section>
  )
}
