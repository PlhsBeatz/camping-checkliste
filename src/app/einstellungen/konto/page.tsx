'use client'

import { apiFehlertext } from '@/lib/api-fehlertext'
import { useState } from 'react'
import Link from 'next/link'
import { KeyRound, LogOut, MonitorSmartphone } from 'lucide-react'
import { ConfigPageLayout } from '@/components/config-page-layout'
import { useAuth } from '@/components/auth-provider'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { useTranslations } from 'next-intl'
import { countUnsentChanges } from '@/lib/offline-db'
import { userRoleLabel } from '@/lib/user-role-labels'

export default function MeinKontoPage() {
  const { user, logout } = useAuth()
  const [logoutAllOpen, setLogoutAllOpen] = useState(false)
  const [logoutAllError, setLogoutAllError] = useState<string | null>(null)
  const t = useTranslations('konto')
  /** Ungesendete Outbox-Einträge – vor dem Abmelden melden (#351) */
  const [unsent, setUnsent] = useState(0)
  const [unsentOpen, setUnsentOpen] = useState(false)

  const ungesendet = async () => {
    try {
      return await countUnsentChanges()
    } catch {
      return 0
    }
  }

  const handleLogout = async () => {
    const count = await ungesendet()
    if (count > 0) {
      setUnsent(count)
      setUnsentOpen(true)
      return
    }
    await logout()
  }

  const openLogoutAll = async () => {
    setUnsent(await ungesendet())
    setLogoutAllOpen(true)
  }

  const handleLogoutAll = async () => {
    setLogoutAllError(null)
    try {
      const res = await fetch('/api/auth/logout-all', { method: 'POST' })
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string }
        setLogoutAllError(apiFehlertext(data) ?? t('logoutAllFailed'))
        return
      }
    } catch {
      setLogoutAllError(t('noConnection'))
      return
    }
    await logout()
  }

  return (
    <ConfigPageLayout requireConfig={false}>
      <div className="space-y-6">
        <Card className="min-w-0 overflow-hidden">
          <CardHeader>
            <CardTitle>{t('credentials')}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div>
              <p className="text-sm text-muted-foreground">{t('email')}</p>
              <p className="font-medium">{user?.email}</p>
            </div>
            <div>
              <p className="text-sm text-muted-foreground">{t('role')}</p>
              <p className="font-medium">{userRoleLabel(user?.role)}</p>
            </div>
            <Button
              asChild
              variant="outline"
              className="w-full sm:w-auto hover:bg-secondary hover:text-secondary-foreground"
            >
              <Link
                href="/einstellungen/passwort-aendern"
                className="flex items-center gap-2"
              >
                <KeyRound className="h-4 w-4" />
                {t('changePassword')}
              </Link>
            </Button>
          </CardContent>
        </Card>

        <Card className="min-w-0 overflow-hidden border-subtle">
          <CardHeader>
            <CardTitle>{t('endSession')}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <p className="text-sm text-muted-foreground">{t('sessionHint')}</p>
            <Button
              type="button"
              variant="outline"
              className="w-full sm:w-auto hover:bg-secondary hover:text-secondary-foreground"
              onClick={() => void handleLogout()}
            >
              <LogOut className="h-4 w-4 mr-2" />
              {t('logout')}
            </Button>
            <p className="text-sm text-muted-foreground pt-2">
              {t('logoutAllHint')}
            </p>
            <Button
              type="button"
              variant="outline"
              className="w-full sm:w-auto hover:bg-secondary hover:text-secondary-foreground"
              onClick={() => void openLogoutAll()}
            >
              <MonitorSmartphone className="h-4 w-4 mr-2" />
              {t('logoutAll')}
            </Button>
            {logoutAllError && (
              <p className="text-sm text-destructive">{logoutAllError}</p>
            )}
          </CardContent>
        </Card>

        <ConfirmDialog
          open={logoutAllOpen}
          onOpenChange={setLogoutAllOpen}
          title={t('logoutAllTitle')}
          description={`${t('logoutAllDescription')}${unsent > 0 ? ` ${t('unsentLogoutAllHint', { count: unsent })}` : ''}`}
          confirmLabel={t('logoutAllConfirm')}
          loadingLabel={t('loggingOut')}
          onConfirm={handleLogoutAll}
        />

        <ConfirmDialog
          open={unsentOpen}
          onOpenChange={setUnsentOpen}
          title={t('unsentTitle')}
          description={t('unsentDescription', { count: unsent })}
          confirmLabel={t('unsentConfirm')}
          loadingLabel={t('loggingOut')}
          onConfirm={logout}
        />
      </div>
    </ConfigPageLayout>
  )
}
