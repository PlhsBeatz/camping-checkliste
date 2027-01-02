'use client'

import type { ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { Plus } from 'lucide-react'
import { RAHMEN_FAB, useImSeitenrahmen } from '@/components/page-shell'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

export type BrandFabProps = {
  onClick: () => void
  'aria-label'?: string
  children?: ReactNode
  className?: string
  /** Button-Klassen (zusätzlich zum Standard) */
  buttonClassName?: string
  /**
   * Seite mit bedienbarer Randspalte (Packliste): Passt der FAB nicht neben den Rahmen,
   * steht er über der Liste statt über der Randspalte.
   */
  nebenRandspalte?: boolean
}

/**
 * Einzelner Floating Action Button (56×56, Brand/Primary).
 * Im gemeinsamen Seitenrahmen sitzt er rechts neben dem Inhalt, bei wenig Platz in der Fensterecke.
 * Multi-Action: weiterhin `FabMenuM3`.
 */
export function BrandFab({
  onClick,
  'aria-label': ariaLabelProp,
  children,
  className,
  buttonClassName,
  nebenRandspalte = false,
}: BrandFabProps) {
  const tc = useTranslations('common')
  const ariaLabel = ariaLabelProp ?? tc('add')
  const imRahmen = useImSeitenrahmen()
  return (
    <div
      data-rahmenlos
      className={cn(
        'fixed bottom-6 right-6 z-30',
        imRahmen && RAHMEN_FAB,
        nebenRandspalte && 'xl:right-[calc(2rem+344px)] min-[1700px]:right-[max(1rem,calc(100%-1672px))]',
        className
      )}
    >
      <Button
        type="button"
        size="icon"
        data-unten-belegt
        onClick={onClick}
        aria-label={ariaLabel}
        className={cn(
          'h-14 w-14 rounded-full shadow-lg hover:shadow-xl transition-shadow',
          'bg-primary hover:bg-primary/90 text-white aspect-square p-0',
          buttonClassName
        )}
      >
        {children ?? <Plus className="h-6 w-6" strokeWidth={2.5} />}
      </Button>
    </div>
  )
}
