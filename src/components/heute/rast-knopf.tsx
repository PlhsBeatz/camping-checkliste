'use client'

import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { useReiseModusContext } from '@/components/reise-modus-provider'

/** An Reisetagen: Rastplatz von Hand erfassen, falls die Automatik nichts vorschlägt (#215) */
export function RastKnopf() {
  const t = useTranslations('heute.rast')
  const { kannRastErfassen, rastErfassen } = useReiseModusContext()
  if (!kannRastErfassen) return null
  return (
    <Button type="button" variant="outline" className="w-full sm:w-auto" onClick={rastErfassen}>
      <span className="material-icons mr-2 text-xl leading-none" aria-hidden>
        {'local_parking'}
      </span>
      {t('knopf')}
    </Button>
  )
}
