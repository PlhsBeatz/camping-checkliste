'use client'

import { useState } from 'react'
import { usePathname } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { ChevronRight, LayoutGrid } from 'lucide-react'
import {
  Drawer,
  DrawerContent,
  DrawerHeader,
  DrawerTitle,
  DrawerDescription,
} from '@/components/ui/drawer'
import { ConfigSubnav } from '@/components/config-subnav'
import { getActiveSettingsItem } from '@/lib/settings-navigation'
import { cn } from '@/lib/utils'

/**
 * Bereichswechsler für Mobilgeräte als Bottom-Sheet (App-Muster).
 * Nur auf Unterseiten – nicht auf /einstellungen.
 */
export function ConfigMobileSectionPicker() {
  const t = useTranslations('einstellungen')
  const pathname = usePathname()
  const [open, setOpen] = useState(false)
  const activeItem = getActiveSettingsItem(pathname)

  if (!activeItem) return null

  return (
    <div className="lg:hidden">
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={cn(
          'w-full flex items-center gap-3 rounded-xl border border-subtle',
          'bg-card px-4 py-3 text-left shadow-sm transition-colors active:bg-muted'
        )}
        aria-haspopup="dialog"
        aria-expanded={open}
      >
        <span
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-brand-muted text-brand-heading"
          aria-hidden
        >
          <LayoutGrid className="h-5 w-5" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-xs text-muted-foreground">{t('switchSection')}</span>
          <span className="block font-semibold text-brand-heading truncate">
            {t(`items.${activeItem.labelKey}`)}
          </span>
        </span>
        <ChevronRight className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden />
      </button>

      <Drawer open={open} onOpenChange={setOpen}>
        <DrawerContent className="max-h-[85vh]">
          <DrawerHeader className="text-left pb-2">
            <DrawerTitle className="text-brand-heading">{t('title')}</DrawerTitle>
            <DrawerDescription>{t('switchSection')}</DrawerDescription>
          </DrawerHeader>
          <div className="overflow-y-auto px-4 pb-8 pt-1">
            <ConfigSubnav variant="grouped" onNavigate={() => setOpen(false)} />
          </div>
        </DrawerContent>
      </Drawer>
    </div>
  )
}
