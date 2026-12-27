'use client'

import type { ReactNode } from 'react'
import { Menu } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { HilfeLink } from '@/components/hilfe/hilfe-link'
import { RAHMEN_BREITE, usePageShell } from '@/components/page-shell'
import type { HilfeThema } from '@/lib/hilfe/ziele'
import { cn } from '@/lib/utils'

export type PageHeaderProps = {
  title: string
  subtitle?: ReactNode
  /** Rechts neben dem Titel (Aktionen, Portale) */
  actions?: ReactNode
  /** Fragezeichen rechts, führt zum passenden Abschnitt der Hilfe */
  hilfe?: HilfeThema
  /** Links vom Titel, z. B. BackLink (zusätzlich zum Menu) */
  leading?: ReactNode
  /** Sticky mit Negativ-Margins (Default). false = nur Flex-Zeile ohne Sticky. */
  sticky?: boolean
  className?: string
  /** Extra Klassen auf der inneren Flex-Zeile */
  rowClassName?: string
}

const stickyClasses =
  'sticky top-0 z-20 bg-card shadow pb-4 -mx-4 px-4 -mt-4 pt-4 md:-mx-6 md:px-6 md:-mt-6 md:pt-6'

/** Fläche eines eigenen Seitenkopfs (mit `data-page-header`), z. B. mit Fortschritt oder Bereichswahl darunter */
export function seitenkopfKlassen(rahmen: boolean): string {
  return cn(stickyClasses, rahmen && 'lg:-mx-8 lg:px-8')
}

/**
 * Kanonischer Seiten-Header: Menu (mobil) + h1 + optional Subtitle/Actions.
 * Muss innerhalb von PageShell gerendert werden.
 */
export function PageHeader({
  title,
  subtitle,
  actions,
  hilfe,
  leading,
  sticky = true,
  className,
  rowClassName,
}: PageHeaderProps) {
  const { openNav, rahmen } = usePageShell()
  const t = useTranslations('nav')

  return (
    <div data-page-header className={cn(sticky && seitenkopfKlassen(rahmen), className)}>
      <div
        className={cn(
          'flex items-center justify-between gap-3 min-w-0',
          rahmen && RAHMEN_BREITE,
          rowClassName
        )}
      >
        <div className="flex items-center gap-3 min-w-0 flex-1">
          <Button
            variant="outline"
            size="icon"
            onClick={openNav}
            className="lg:hidden shrink-0"
            aria-label={t('openMenu')}
          >
            <Menu className="h-5 w-5" />
          </Button>
          {leading}
          <div className="min-w-0">
            <h1 className="text-lg sm:text-xl font-bold tracking-tight text-brand-heading truncate">
              {title}
            </h1>
            {subtitle ? (
              <div className="text-xs sm:text-sm text-muted-foreground mt-0.5">
                {subtitle}
              </div>
            ) : null}
          </div>
        </div>
        {actions || hilfe ? (
          <div className="flex shrink-0 items-center justify-end gap-2 min-h-9">
            {hilfe ? <HilfeLink thema={hilfe} /> : null}
            {actions}
          </div>
        ) : null}
      </div>
    </div>
  )
}
