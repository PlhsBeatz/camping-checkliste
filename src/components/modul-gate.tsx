'use client'

import type { ReactNode } from 'react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { useAuth, useModulAktiv } from '@/components/auth-provider'
import { BrandEmptyState } from '@/components/brand-empty-state'
import { BrandIconWell } from '@/components/brand-icon-well'
import { PageShell } from '@/components/page-shell'
import { PageHeader } from '@/components/page-header'
import { Button } from '@/components/ui/button'
import { canManageModule } from '@/lib/faehigkeiten'
import type { Modul } from '@/lib/module'

/**
 * Seiten eines abschaltbaren Moduls (#255): ist es im Team aus, gesperrt oder nicht eingerichtet,
 * erscheint ein Hinweis statt der Seite (die API antwortet dort ohnehin mit `module_disabled`).
 */
export function ModulGate({ modul, children }: { modul: Modul; children: ReactNode }) {
  const an = useModulAktiv(modul)
  const { user, loading } = useAuth()
  const t = useTranslations('module')
  if (loading || an) return <>{children}</>
  const darfSchalten = !!user && canManageModule({ role: user.role })
  return (
    <PageShell rahmen containerClassName="space-y-6">
      <PageHeader title={t(`name.${modul}`)} />
      <BrandEmptyState
        illustration={<BrandIconWell icon="extension_off" className="h-16 w-16" iconClassName="text-4xl" />}
        title={t('ausTitel')}
        description={darfSchalten ? t('ausHinweisInhaber') : t('ausHinweis')}
      >
        {darfSchalten && (
          <Button asChild>
            <Link href="/einstellungen/module" prefetch={false}>
              {t('zuDenModulen')}
            </Link>
          </Button>
        )}
      </BrandEmptyState>
    </PageShell>
  )
}
