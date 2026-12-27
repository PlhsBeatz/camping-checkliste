'use client'

import { useEffect, type ReactNode } from 'react'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Menu } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { seitenkopfKlassen } from '@/components/page-header'
import { HilfeLink } from '@/components/hilfe/hilfe-link'
import { PageShell, RAHMEN_BREITE, usePageShell } from '@/components/page-shell'
import { ListSkeleton } from '@/components/list-skeleton'
import { BackLink } from '@/components/back-link'
import { ConfigSubnav } from '@/components/config-subnav'
import { ConfigMobileSectionPicker } from '@/components/config-mobile-section-picker'
import { useAuth } from '@/components/auth-provider'
import { getActiveSettingsItem } from '@/lib/settings-navigation'
import { HILFE_JE_EINSTELLUNG, type HilfeThema } from '@/lib/hilfe/ziele'
import { cn } from '@/lib/utils'

/** Nav-Spalte – gleiche Breite auf Hub (mobil) und Desktop-Unterseiten */
export const SETTINGS_NAV_COLUMN_CLASS = 'w-full lg:w-56 xl:w-60'

interface ConfigPageLayoutProps {
  children: ReactNode
  headerActions?: ReactNode
  afterContent?: ReactNode
  /** Stammdaten/Admin-Seiten: erfordert canAccessConfig */
  requireConfig?: boolean
  /** Nur System-Admin (z. B. Integrationen) */
  requireSystemAdmin?: boolean
}

/** Sticky-Chrome mit Breadcrumb/Picker – braucht PageShell-Context fürs Menü. */
function ConfigPageChrome({
  isSettingsHub,
  pageTitle,
  headerActions,
  hilfe,
}: {
  isSettingsHub: boolean
  pageTitle: string
  headerActions?: ReactNode
  hilfe?: HilfeThema
}) {
  const { openNav } = usePageShell()
  const t = useTranslations('einstellungen')
  const tNav = useTranslations('nav')

  return (
    <div data-page-header className={cn(seitenkopfKlassen(true), 'space-y-3')}>
      <div className={cn('flex items-center justify-between gap-4', RAHMEN_BREITE)}>
        <div className="flex items-center gap-3 min-w-0">
          <Button
            variant="outline"
            size="icon"
            onClick={openNav}
            className="lg:hidden shrink-0"
            aria-label={tNav('openMenu')}
          >
            <Menu className="h-5 w-5" />
          </Button>
          {!isSettingsHub ? (
            <BackLink
              href="/einstellungen"
              label={t('backToSettings')}
              variant="icon"
              visible="lgHidden"
              className="-ml-1"
            />
          ) : null}
          <div className="min-w-0">
            {!isSettingsHub ? (
              <p className="hidden lg:block text-xs text-muted-foreground mb-0.5">
                <Link
                  href="/einstellungen"
                  className="hover:text-foreground transition-colors"
                >
                  {t('title')}
                </Link>
              </p>
            ) : null}
            <h1 className="text-lg sm:text-xl font-bold tracking-tight text-brand-heading truncate">
              {pageTitle}
            </h1>
          </div>
        </div>
        {headerActions || hilfe ? (
          <div className="flex shrink-0 items-center gap-2">
            {hilfe ? <HilfeLink thema={hilfe} /> : null}
            {headerActions}
          </div>
        ) : null}
      </div>

      {!isSettingsHub && <ConfigMobileSectionPicker />}
    </div>
  )
}

export function ConfigPageLayout({
  children,
  headerActions,
  afterContent,
  requireConfig = true,
  requireSystemAdmin = false,
}: ConfigPageLayoutProps) {
  const { user, canAccessConfig, canAccessSystemAdmin, loading } = useAuth()
  const t = useTranslations('einstellungen')
  const tc = useTranslations('common')
  const router = useRouter()
  const pathname = usePathname()
  const isSettingsHub =
    pathname === '/einstellungen' || pathname === '/konfiguration'
  const activeItem = getActiveSettingsItem(pathname)
  const pageTitle =
    isSettingsHub || !activeItem ? t('title') : t(`items.${activeItem.labelKey}`)

  const needsConfig = requireConfig || requireSystemAdmin

  useEffect(() => {
    if (loading) return
    if (!user) {
      router.replace('/login')
      return
    }
    if (needsConfig && !canAccessConfig) {
      router.replace('/einstellungen')
      return
    }
    if (requireSystemAdmin && !canAccessSystemAdmin) {
      router.replace('/einstellungen')
    }
  }, [
    loading,
    user,
    needsConfig,
    canAccessConfig,
    canAccessSystemAdmin,
    requireSystemAdmin,
    router,
  ])

  const blocked =
    loading ||
    !user ||
    (needsConfig && !canAccessConfig) ||
    (requireSystemAdmin && !canAccessSystemAdmin)

  return (
    <PageShell
      rahmen
      afterContent={blocked ? undefined : afterContent}
      containerClassName="flex flex-col gap-4 lg:gap-6"
    >
      <ConfigPageChrome
        isSettingsHub={isSettingsHub}
        pageTitle={pageTitle}
        headerActions={blocked ? undefined : headerActions}
        hilfe={HILFE_JE_EINSTELLUNG[pathname]}
      />

      <div className="flex flex-col lg:flex-row lg:gap-6 lg:items-start">
        <aside
          className={cn('hidden lg:block shrink-0', SETTINGS_NAV_COLUMN_CLASS)}
        >
          <ConfigSubnav />
        </aside>

        <div className="flex-1 min-w-0 flex flex-col gap-4 lg:gap-0">
          {/* Rechte noch offen: Navigation und Titel stehen schon, der Inhalt folgt */}
          <div>{blocked ? <ListSkeleton label={tc('laedt')} /> : children}</div>
        </div>
      </div>
    </PageShell>
  )
}
