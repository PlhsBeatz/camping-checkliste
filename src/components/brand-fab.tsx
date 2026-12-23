'use client'

import type { ReactNode } from 'react'
import { Plus } from 'lucide-react'
import { useImSeitenrahmen } from '@/components/page-shell'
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
   * Packliste: FAB nach links versetzen, wenn die Packprofil-Sidebar offen ist
   * (`lg:right-[calc(20rem+1.5rem)]`)
   */
  offsetPackSidebar?: boolean
}

/**
 * Einzelner Floating Action Button (56×56, Brand/Primary).
 * Im gemeinsamen Seitenrahmen sitzt er rechts neben dem Inhalt, bei wenig Platz in der Fensterecke.
 * Multi-Action: weiterhin `FabMenuM3`.
 */
export function BrandFab({
  onClick,
  'aria-label': ariaLabel = 'Hinzufügen',
  children,
  className,
  buttonClassName,
  offsetPackSidebar = false,
}: BrandFabProps) {
  const imRahmen = useImSeitenrahmen()
  return (
    <div
      className={cn(
        'fixed bottom-6 right-6 z-30',
        // 1672 px = Navigation 280 + Abstand 32 + Rahmen 1280 + Abstand 24 + Button 56
        imRahmen && 'lg:right-[max(2rem,calc(100%-1672px))]',
        offsetPackSidebar && 'lg:right-[calc(20rem+1.5rem)]',
        className
      )}
    >
      <Button
        type="button"
        size="icon"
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
