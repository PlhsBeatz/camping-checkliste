'use client'

import type { ReactNode } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { ArrowLeft, BarChart3, Building2, LogOut, ScrollText, Server } from 'lucide-react'
import { AppLogo } from '@/components/app-logo'
import { BrandSpinner } from '@/components/brand-spinner'
import { PageShell } from '@/components/page-shell'
import { useAuth } from '@/components/auth-provider'
import { cn } from '@/lib/utils'

const navItemIdle = 'text-foreground dark:text-muted-foreground hover:bg-muted hover:text-foreground'

/** Eigene Navigation des Betriebsbereichs (#410) – getrennt von der App-Navigation eines Teams */
function BetriebSidebar({ isOpen, onClose }: { isOpen: boolean; onClose: () => void }) {
  const pathname = usePathname()
  const t = useTranslations('betrieb')
  const { betreiberOhneTeam, logout } = useAuth()
  const items = [
    { href: '/betrieb', label: t('navTeams'), icon: Building2, active: pathname === '/betrieb' || pathname.startsWith('/betrieb/teams') },
    { href: '/betrieb/nutzung', label: t('navNutzung'), icon: BarChart3, active: pathname.startsWith('/betrieb/nutzung') },
    { href: '/betrieb/plattform', label: t('navPlattform'), icon: Server, active: pathname.startsWith('/betrieb/plattform') },
    { href: '/betrieb/protokoll', label: t('navProtokoll'), icon: ScrollText, active: pathname.startsWith('/betrieb/protokoll') },
  ]
  return (
    <>
      {isOpen && <div className="fixed inset-0 bg-black/50 z-40 lg:hidden" onClick={onClose} />}
      <aside
        className={cn(
          'fixed inset-y-0 left-0 z-50 flex w-[280px] flex-col bg-card',
          'pb-[env(safe-area-inset-bottom)] transition-transform duration-300 ease-in-out',
          isOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        )}
      >
        <div className="shrink-0 p-6 bg-brand">
          <AppLogo size="default" bottomText={t('title')} />
        </div>
        <nav className="min-h-0 flex-1 overflow-y-auto py-4">
          <div className="px-3 space-y-1">
            {items.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                prefetch={false}
                onClick={onClose}
                className={cn(
                  'flex items-center gap-3 px-4 py-3 text-sm font-medium rounded-lg transition-colors',
                  item.active ? 'nav-item-active' : navItemIdle
                )}
              >
                <item.icon className="h-5 w-5" />
                <span className="text-xs tracking-wide">{item.label}</span>
              </Link>
            ))}
          </div>
        </nav>
        <div className="shrink-0 border-t border-subtle px-3 py-2">
          {betreiberOhneTeam ? (
            <button
              type="button"
              onClick={() => void logout()}
              className={cn('flex items-center gap-3 w-full px-4 py-3 text-sm font-medium rounded-lg', navItemIdle)}
            >
              <LogOut className="h-5 w-5" />
              <span className="text-xs tracking-wide">{t('logout')}</span>
            </button>
          ) : (
            <Link
              href="/"
              prefetch={false}
              className={cn('flex items-center gap-3 w-full px-4 py-3 text-sm font-medium rounded-lg', navItemIdle)}
            >
              <ArrowLeft className="h-5 w-5" />
              <span className="text-xs tracking-wide">{t('backToApp')}</span>
            </Link>
          )}
        </div>
      </aside>
    </>
  )
}

/** Seitenrahmen für `/betrieb/**`: eigene Navigation, nur für Betreiber */
export function BetriebShell({ children }: { children: ReactNode }) {
  const { user, loading, betreiberOhneTeam } = useAuth()
  const t = useTranslations('betrieb')
  if (loading) return <BrandSpinner />
  return (
    <PageShell rahmen containerClassName="space-y-6" sidebar={(p) => <BetriebSidebar {...p} />}>
      {user?.ist_betreiber || betreiberOhneTeam ? children : <p className="text-sm text-muted-foreground">{t('forbidden')}</p>}
    </PageShell>
  )
}
