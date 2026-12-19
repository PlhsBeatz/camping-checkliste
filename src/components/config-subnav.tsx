'use client'

import { useMemo } from 'react'
import { usePathname } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { useAuth } from '@/components/auth-provider'
import { GroupedNavList } from '@/components/grouped-nav-list'
import {
  SETTINGS_NAV_GROUPS,
  isSettingsNavItemActive,
} from '@/lib/settings-navigation'

interface ConfigSubnavProps {
  className?: string
  /** @deprecated Nur noch grouped; Alias „mobile“/„sidebar“ bleiben kompatibel */
  variant?: 'grouped' | 'mobile' | 'sidebar'
  /** Nach Navigation (z. B. Bottom-Sheet schließen) */
  onNavigate?: () => void
}

function useVisibleSettingsGroups() {
  const { canAccessConfig, canAccessSystemAdmin, user } = useAuth()
  const aktiveModule = user?.module

  return useMemo(
    () =>
      SETTINGS_NAV_GROUPS.map((group) => {
        if (group.configOnly && !canAccessConfig) return { ...group, items: [] }
        if (group.systemAdminOnly && !canAccessSystemAdmin) {
          return { ...group, items: [] }
        }
        return {
          ...group,
          items: group.items.filter((item) => {
            if (item.systemAdminOnly && !canAccessSystemAdmin) return false
            if (item.configOnly && !canAccessConfig) return false
            if (item.modul && aktiveModule && !aktiveModule.includes(item.modul)) return false
            return true
          }),
        }
      }).filter((group) => group.items.length > 0),
    [canAccessConfig, canAccessSystemAdmin, aktiveModule]
  )
}

/** Einheitliche gruppierte Settings-Nav (Hub, Desktop-Spalte, Drawer). */
export function ConfigSubnav({
  className,
  onNavigate,
}: ConfigSubnavProps) {
  const t = useTranslations('einstellungen')
  const pathname = usePathname()
  const visibleGroups = useVisibleSettingsGroups()

  return (
    <GroupedNavList
      aria-label={t('title')}
      className={className}
      onNavigate={onNavigate}
      groups={visibleGroups.map((group) => ({
        label: t(`groups.${group.labelKey}`),
        items: group.items.map((item) => ({
          label: t(`items.${item.labelKey}`),
          href: item.href,
          active: isSettingsNavItemActive(pathname, item.href),
        })),
      }))}
    />
  )
}
