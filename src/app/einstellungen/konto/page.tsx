'use client'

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
        setLogoutAllError(data.error ?? 'Abmelden auf allen Geräten fehlgeschlagen')
        return
      }
    } catch {
      setLogoutAllError('Keine Verbindung – bitte online erneut versuchen')
      return
    }
    await logout()
  }

  return (
    <ConfigPageLayout requireConfig={false}>
      <div className="space-y-6">
        <Card className="min-w-0 overflow-hidden">
          <CardHeader>
            <CardTitle>Zugangsdaten</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div>
              <p className="text-sm text-muted-foreground">E-Mail</p>
              <p className="font-medium">{user?.email}</p>
            </div>
            <div>
              <p className="text-sm text-muted-foreground">Rolle</p>
              <p className="font-medium capitalize">{user?.role}</p>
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
                Passwort ändern
              </Link>
            </Button>
          </CardContent>
        </Card>

        <Card className="min-w-0 overflow-hidden border-subtle">
          <CardHeader>
            <CardTitle>Sitzung beenden</CardTitle>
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
              Abmelden
            </Button>
            <p className="text-sm text-muted-foreground pt-2">
              Gerät verloren oder woanders noch angemeldet? Damit werden alle Sitzungen
              beendet – auch diese.
            </p>
            <Button
              type="button"
              variant="outline"
              className="w-full sm:w-auto hover:bg-secondary hover:text-secondary-foreground"
              onClick={() => void openLogoutAll()}
            >
              <MonitorSmartphone className="h-4 w-4 mr-2" />
              Auf allen Geräten abmelden
            </Button>
            {logoutAllError && (
              <p className="text-sm text-destructive">{logoutAllError}</p>
            )}
          </CardContent>
        </Card>

        <ConfirmDialog
          open={logoutAllOpen}
          onOpenChange={setLogoutAllOpen}
          title="Auf allen Geräten abmelden?"
          description={`Alle Geräte, auf denen Sie angemeldet sind, werden abgemeldet – auch dieses. Danach müssen Sie sich überall neu anmelden.${unsent > 0 ? ` ${t('unsentLogoutAllHint', { count: unsent })}` : ''}`}
          confirmLabel="Überall abmelden"
          loadingLabel="Wird abgemeldet..."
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
