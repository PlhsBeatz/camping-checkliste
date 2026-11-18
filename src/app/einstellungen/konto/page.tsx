'use client'

import { useState } from 'react'
import Link from 'next/link'
import { KeyRound, LogOut, MonitorSmartphone } from 'lucide-react'
import { ConfigPageLayout } from '@/components/config-page-layout'
import { useAuth } from '@/components/auth-provider'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'

export default function MeinKontoPage() {
  const { user, logout } = useAuth()
  const [logoutAllOpen, setLogoutAllOpen] = useState(false)
  const [logoutAllError, setLogoutAllError] = useState<string | null>(null)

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
            <p className="text-sm text-muted-foreground">
              Hier können Sie sich von diesem Gerät abmelden. Offline zwischengespeicherte
              Daten bleiben auf dem Gerät, bis Sie die App-Daten löschen.
            </p>
            <Button
              type="button"
              variant="outline"
              className="w-full sm:w-auto hover:bg-secondary hover:text-secondary-foreground"
              onClick={() => logout()}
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
              onClick={() => setLogoutAllOpen(true)}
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
          description="Alle Geräte, auf denen Sie angemeldet sind, werden abgemeldet – auch dieses. Danach müssen Sie sich überall neu anmelden."
          confirmLabel="Überall abmelden"
          loadingLabel="Wird abgemeldet..."
          onConfirm={handleLogoutAll}
        />
      </div>
    </ConfigPageLayout>
  )
}
