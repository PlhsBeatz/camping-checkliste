'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { useAuth, type AuthTeam } from '@/components/auth-provider'
import { ResponsiveModal } from '@/components/ui/responsive-modal'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { ListTile } from '@/components/list-tile'
import { useTeamWechsel } from '@/hooks/use-team-wechsel'
import { userRoleLabel } from '@/lib/user-role-labels'
import { cn } from '@/lib/utils'

/**
 * Teamwechsler in der Navigation (#405) – nur sichtbar, wenn der Benutzer mehr als einem Team angehört.
 */
export function TeamWechsler({ onGewechselt }: { onGewechselt?: () => void }) {
  const t = useTranslations('teamWechsel')
  const { user } = useAuth()
  const { wechseln, wechseltZu } = useTeamWechsel()
  const [offen, setOffen] = useState(false)
  const [fehler, setFehler] = useState<string | null>(null)
  const [ungesendet, setUngesendet] = useState<{ team: AuthTeam; anzahl: number } | null>(null)

  const teams = user?.teams ?? []
  if (teams.length < 2 || !user?.mandant) return null
  const aktivId = user.mandant.id

  const ausfuehren = async (team: AuthTeam, ungesendetVerwerfen = false) => {
    setFehler(null)
    const ergebnis = await wechseln(team.id, { ungesendetVerwerfen })
    if (ergebnis.status === 'ungesendet') {
      setUngesendet({ team, anzahl: ergebnis.anzahl })
    } else if (ergebnis.status === 'fehler') {
      setFehler(
        ergebnis.code === 'offline'
          ? t('fehlerOffline')
          : ergebnis.code === 'tenant_locked'
            ? t('fehlerGesperrt')
            : t('fehlerAllgemein')
      )
    } else {
      onGewechselt?.()
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setFehler(null)
          setOffen(true)
        }}
        className="flex w-full items-center gap-3 rounded-lg px-4 py-3 text-left text-foreground transition-colors hover:bg-muted dark:text-muted-foreground"
      >
        <span className="material-icons text-xl" aria-hidden="true">{'groups'}</span>
        <span className="min-w-0 flex-1 truncate text-xs font-medium tracking-wide">
          {t('ausloeser', { name: user.mandant.name })}
          <span className="sr-only">{` – ${t('ausloeserHinweis')}`}</span>
        </span>
        <span className="material-icons text-lg text-muted-foreground" aria-hidden="true">{'swap_horiz'}</span>
      </button>

      <ResponsiveModal open={offen} onOpenChange={setOffen} title={t('titel')} description={t('beschreibung')}>
        <div className="space-y-2">
          {teams.map((team) => {
            const aktiv = team.id === aktivId
            const gesperrt = team.status !== 'aktiv'
            return (
              <ListTile key={team.id} asChild>
                <button
                  type="button"
                  disabled={aktiv || gesperrt || wechseltZu !== null}
                  aria-current={aktiv ? 'true' : undefined}
                  onClick={() => void ausfuehren(team)}
                  className={cn(
                    'flex w-full items-center gap-3 text-left transition-colors',
                    aktiv ? 'border-primary' : gesperrt ? 'text-muted-foreground' : 'hover:bg-muted'
                  )}
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{team.name}</span>
                    <span className="block text-xs text-muted-foreground">{userRoleLabel(team.rolle)}</span>
                  </span>
                  {aktiv ? (
                    <span className="text-xs font-medium text-brand-heading">{t('aktiv')}</span>
                  ) : gesperrt ? (
                    <span className="text-xs text-muted-foreground">
                      {team.status === 'loeschung_angefordert' ? t('loeschungAngefordert') : t('gesperrt')}
                    </span>
                  ) : wechseltZu === team.id ? (
                    <span className="text-xs text-muted-foreground">{t('wechselt')}</span>
                  ) : null}
                </button>
              </ListTile>
            )
          })}
          {fehler ? (
            <p role="alert" className="text-sm text-destructive">
              {fehler}
            </p>
          ) : null}
        </div>
      </ResponsiveModal>

      <ConfirmDialog
        open={ungesendet !== null}
        onOpenChange={(open) => {
          if (!open) setUngesendet(null)
        }}
        title={t('ungesendetTitel')}
        description={t('ungesendetBeschreibung', { count: ungesendet?.anzahl ?? 0 })}
        confirmLabel={t('ungesendetBestaetigen')}
        variant="destructive"
        isLoading={wechseltZu !== null}
        onConfirm={async () => {
          const team = ungesendet?.team
          setUngesendet(null)
          if (team) await ausfuehren(team, true)
        }}
      />
    </>
  )
}
