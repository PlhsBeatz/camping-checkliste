'use client'

import type { Modul } from '@/lib/module'
import { useState, useEffect } from 'react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { usePathname } from 'next/navigation'
import { ChevronDown, ChevronRight } from 'lucide-react'
import { AppLogo } from '@/components/app-logo'
import { TeamWechsler } from '@/components/team-wechsler'
import { useAuth } from '@/components/auth-provider'
import { cn } from '@/lib/utils'
import { isSettingsRoute } from '@/lib/settings-navigation'
import { useAttentionBadge } from '@/hooks/use-attention-badge'
import { useBookingImportBadge } from '@/components/booking-import-badge-provider'
import { useSmartSuggestionsBadge } from '@/hooks/use-smart-suggestions-badge'

interface NavigationSidebarProps {
  isOpen: boolean
  onClose: () => void
}

export function NavigationSidebar({ isOpen, onClose }: NavigationSidebarProps) {
  const pathname = usePathname()
  const t = useTranslations('nav')
  const { user, canReadWartung, canReadOptimierung, canAccessConfig } = useAuth()
  // Abschaltbare Module (#255); ohne Angabe (älterer Cache) alles an
  const modulAn = (m: Modul) => !user?.module || user.module.includes(m)
  const tb = useTranslations('betrieb')
  const [toolsExpanded, setToolsExpanded] = useState(false)
  const attentionCount = useAttentionBadge()
  const bookingImportCount = useBookingImportBadge()
  const suggestionsCount = useSmartSuggestionsBadge()

  useEffect(() => {
    if (pathname.startsWith('/tools')) setToolsExpanded(true)
  }, [pathname])

  const menuItems = [
    {
      icon: 'today',
      label: t('heute'),
      href: '/',
      active: pathname === '/',
      badge: attentionCount,
    },
    {
      icon: 'checklist',
      label: t('packliste'),
      href: '/packliste',
      active: pathname.startsWith('/packliste'),
    },
    {
      icon: 'analytics',
      label: t('packStatus'),
      href: '/pack-status',
      active: pathname.startsWith('/pack-status')
    },
    {
      icon: 'event',
      label: t('urlaube'),
      href: '/urlaube',
      active: pathname.startsWith('/urlaube'),
      badge: canAccessConfig ? bookingImportCount : undefined,
    },
    {
      icon: 'inventory_2',
      label: t('ausruestung'),
      href: '/ausruestung',
      active: pathname.startsWith('/ausruestung')
    },
    {
      icon: 'park',
      label: t('campingplaetze'),
      href: '/campingplaetze',
      active: pathname.startsWith('/campingplaetze')
    },
    {
      icon: 'local_parking',
      label: t('rastplaetze'),
      href: '/rastplaetze',
      active: pathname.startsWith('/rastplaetze'),
      modul: 'rastplaetze' as Modul,
    }
  ].filter((item) => !('modul' in item) || !item.modul || modulAn(item.modul))

  const toolsItems: {
    label: string
    href: string
    requiresRead?: 'wartung' | 'optimierung'
    badge?: number
    modul: Modul
  }[] = [
    { label: t('sonnenAusrichtung'), href: '/tools/sonnen-ausrichtung', modul: 'sonnen_ausrichtung' },
    { label: t('checklisten'), href: '/tools/checklisten', modul: 'checklisten' },
    { label: t('wartung'), href: '/tools/wartung', requiresRead: 'wartung', modul: 'wartung' },
    { label: t('verbrauch'), href: '/tools/verbrauch', requiresRead: 'wartung', modul: 'verbrauch' },
    { label: t('optimierungen'), href: '/tools/optimierungen', requiresRead: 'optimierung', modul: 'optimierungen' },
    { label: t('vorschlaege'), href: '/tools/vorschlaege', badge: suggestionsCount, modul: 'vorschlaege' },
  ]

  const visibleToolsItems = toolsItems.filter((item) => {
    if (!modulAn(item.modul)) return false
    if (item.requiresRead === 'wartung') return canReadWartung
    if (item.requiresRead === 'optimierung') return canReadOptimierung
    return true
  })

  /** Light Mode: deutlich dunkler als text-muted-foreground; Dark Mode unverändert */
  const navItemIdle =
    'text-foreground dark:text-muted-foreground hover:bg-muted hover:text-foreground'

  return (
    <>
      {/* Mobile Overlay */}
      {isOpen && (
        <div
          className="fixed inset-0 bg-black/50 z-40 lg:hidden"
          onClick={onClose}
        />
      )}

      {/* inset-y-0 statt h-dvh/h-screen: volle Viewport-Höhe ohne Extra-Scrollbar am Desktop;
          min-h-0 am Nav hält den Einstellungen-Footer auf Phones sichtbar. */}
      <aside
        className={cn(
          'fixed inset-y-0 left-0 z-50 flex w-[280px] flex-col bg-card',
          'pb-[env(safe-area-inset-bottom)] transition-transform duration-300 ease-in-out',
          isOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        )}
      >
        {/* Logo & Untertitel */}
        <div className="shrink-0 p-6 bg-brand">
          <AppLogo size="default" bottomText={t('appSubtitle')} />
        </div>

        {/* Navigation – min-h-0 damit Flex-Footer sichtbar bleibt */}
        <nav className="min-h-0 flex-1 overflow-y-auto overscroll-contain touch-pan-y py-4">
          {/* Teamwechsler (#405) – nur bei mehreren Teams */}
          <div className="px-3 pb-2 empty:hidden">
            <TeamWechsler onGewechselt={onClose} />
          </div>

          {/* Main Menu Items – kein Link-Prefetch: die Sidebar steht auf jeder Seite, sonst rendert der
              Worker bei jedem Seitenaufruf alle Ziele gleichzeitig vor (1102 auf dem Free Tier). */}
          <div className="px-3 space-y-1">
            {menuItems.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                prefetch={false}
                onClick={() => onClose()}
                className={cn(
                  'flex items-center gap-3 px-4 py-3 text-sm font-medium rounded-lg transition-colors',
                  item.active ? 'nav-item-active' : navItemIdle
                )}
              >
                <span className="material-icons text-xl">{item.icon}</span>
                <span className="text-xs tracking-wide">{item.label}</span>
                {'badge' in item && typeof item.badge === 'number' && item.badge > 0 ? (
                  <span
                    className={cn(
                      'ml-auto min-w-[1.25rem] h-5 px-1 rounded-full text-[10px] font-semibold flex items-center justify-center tabular-nums',
                      item.active
                        ? 'bg-white text-brand-heading'
                        : 'bg-brand text-white'
                    )}
                  >
                    {item.badge > 9 ? t('badgeOverflow') : item.badge}
                  </span>
                ) : item.active ? (
                  <div className="ml-auto w-2 h-2 bg-white rounded-full" data-keep-white />
                ) : null}
              </Link>
            ))}
          </div>

          {/* Tools Dropdown – nur, wenn mindestens ein Tool-Modul an ist (#255) */}
          {visibleToolsItems.length > 0 && (
          <div className="mt-4 px-3">
            <button
              onClick={() => setToolsExpanded(!toolsExpanded)}
              className={cn(
                'flex items-center justify-between w-full px-4 py-3 text-sm font-medium rounded-lg transition-colors',
                navItemIdle
              )}
            >
              <div className="flex items-center gap-3">
                <span className="material-icons text-xl">{'build'}</span>
                <span className="text-xs tracking-wide">{t('tools')}</span>
              </div>
              {toolsExpanded ? (
                <ChevronDown className="w-4 h-4" />
              ) : (
                <ChevronRight className="w-4 h-4" />
              )}
            </button>

            {/* Tools Submenu */}
            {toolsExpanded && (
              <div className="mt-1 ml-11 space-y-1">
                {visibleToolsItems.map((item) => (
                  <Link
                    key={item.href}
                    href={item.href}
                    prefetch={false}
                    onClick={() => onClose()}
                    className={cn(
                      'flex items-center justify-between px-4 py-2 text-xs tracking-wide rounded-lg transition-colors',
                      pathname === item.href || pathname.startsWith(item.href + '/')
                        ? 'text-brand-heading font-medium bg-muted'
                        : navItemIdle
                    )}
                  >
                    <span>{item.label}</span>
                    {item.badge != null && item.badge > 0 ? (
                      <span className="min-w-[1.25rem] h-5 px-1 rounded-full text-[10px] font-semibold flex items-center justify-center tabular-nums bg-brand text-white">
                        {item.badge > 9 ? t('badgeOverflow') : item.badge}
                      </span>
                    ) : null}
                  </Link>
                ))}
              </div>
            )}
          </div>
          )}
        </nav>

        <div className="shrink-0 border-t border-subtle px-3 py-2">
          {user?.ist_betreiber && (
            <Link
              href="/betrieb"
              prefetch={false}
              onClick={() => onClose()}
              className={cn(
                'flex items-center gap-3 w-full px-4 py-3 text-sm font-medium rounded-lg transition-colors',
                pathname.startsWith('/betrieb') ? 'nav-item-active' : navItemIdle
              )}
            >
              <span className="material-icons text-xl">{'admin_panel_settings'}</span>
              <span className="text-xs tracking-wide">{tb('navLabel')}</span>
            </Link>
          )}
          <Link
            href="/einstellungen"
            prefetch={false}
            onClick={() => onClose()}
            className={cn(
              'flex items-center gap-3 w-full px-4 py-3 text-sm font-medium rounded-lg transition-colors',
              isSettingsRoute(pathname) ? 'nav-item-active' : navItemIdle
            )}
          >
            <span className="material-icons text-xl">{'settings'}</span>
            <span className="text-xs tracking-wide">{t('einstellungen')}</span>
          </Link>
        </div>
      </aside>

      {/* Add Material Icons font if not already included */}
      <link
        href="https://fonts.googleapis.com/icon?family=Material+Icons"
        rel="stylesheet"
      />
    </>
  )
}
