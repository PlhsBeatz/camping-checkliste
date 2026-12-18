'use client'

import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { BetriebShell } from '@/components/betrieb/betrieb-shell'
import { PageHeader } from '@/components/page-header'
import { ListTile } from '@/components/list-tile'
import { ListSkeleton } from '@/components/list-skeleton'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { ResponsiveModal } from '@/components/ui/responsive-modal'
import { ApiQueryError, fetchApiData } from '@/lib/api-query'
import type { BetriebMandant } from '@/lib/betrieb/mandanten'
import { formatDate } from '@/lib/i18n/format'
import { queryKeys } from '@/lib/query-keys'
import { cn } from '@/lib/utils'

const URL = '/api/betrieb/mandanten'

function TeamsInhalt() {
  const t = useTranslations('betrieb')
  const tc = useTranslations('common')
  const queryClient = useQueryClient()
  const { data, isPending, isError } = useQuery({
    queryKey: queryKeys.betrieb.mandanten,
    queryFn: () => fetchApiData<BetriebMandant[]>(URL),
  })
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [fehler, setFehler] = useState<string | null>(null)
  const [umbenennen, setUmbenennen] = useState<BetriebMandant | null>(null)
  const [neuerName, setNeuerName] = useState('')

  const neuLaden = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: queryKeys.betrieb.mandanten }),
      queryClient.invalidateQueries({ queryKey: queryKeys.betrieb.protokoll }),
    ])

  const ausfuehren = async (fn: () => Promise<unknown>) => {
    setBusy(true)
    setFehler(null)
    try {
      await fn()
      await neuLaden()
      return true
    } catch (e) {
      setFehler(e instanceof ApiQueryError ? e.message : tc('saveFailed'))
      return false
    } finally {
      setBusy(false)
    }
  }

  const anlegen = async () => {
    const ok = await ausfuehren(() =>
      fetchApiData(URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: name.trim() }),
      })
    )
    if (ok) setName('')
  }

  const aendern = (id: string, aenderung: { name?: string; status?: 'aktiv' | 'gesperrt' }) =>
    ausfuehren(() =>
      fetchApiData(`${URL}/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(aenderung),
      })
    )

  const sperren = (m: BetriebMandant) => {
    if (typeof window !== 'undefined' && !window.confirm(t('sperrenConfirm', { name: m.name }))) return
    void aendern(m.id, { status: 'gesperrt' })
  }

  return (
    <>
      <PageHeader title={t('navTeams')} subtitle={t('teamsSubtitle')} />

      <Card>
        <CardHeader className="pb-4">
          <CardTitle className="text-base">{t('neuesTeam')}</CardTitle>
          <CardDescription>{t('neuesTeamHint')}</CardDescription>
        </CardHeader>
        <CardContent>
          <form
            className="flex flex-wrap items-end gap-2"
            onSubmit={(e) => {
              e.preventDefault()
              if (name.trim()) void anlegen()
            }}
          >
            <div className="min-w-[14rem] flex-1 space-y-1.5">
              <Label htmlFor="betrieb-team-name">{t('neuesTeamName')}</Label>
              <Input id="betrieb-team-name" value={name} maxLength={100} onChange={(e) => setName(e.target.value)} />
            </div>
            <Button type="submit" disabled={busy || !name.trim()}>
              {t('anlegen')}
            </Button>
          </form>
        </CardContent>
      </Card>

      {fehler && (
        <p className="text-sm text-destructive" role="alert">
          {fehler}
        </p>
      )}

      {isPending ? (
        <ListSkeleton label={t('teamsLoading')} />
      ) : isError ? (
        <p className="text-sm text-destructive">{t('loadFailed')}</p>
      ) : (
        <div className="space-y-3">
          {data.map((m) => (
            <ListTile key={m.id} className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="font-medium truncate">{m.name}</p>
                <p className="text-xs text-muted-foreground">
                  <span
                    className={cn(
                      'mr-2 rounded-full px-2 py-0.5',
                      m.status === 'aktiv' ? 'bg-brand-muted text-brand-heading' : 'bg-muted text-accent-orange'
                    )}
                  >
                    {t(`status.${m.status}`)}
                  </span>
                  {t('mitglieder', { anzahl: m.mitglieder })} · {t('erstellt', { datum: formatDate(m.erstellt_am) })}
                </p>
              </div>
              <div className="flex gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() => {
                    setUmbenennen(m)
                    setNeuerName(m.name)
                  }}
                >
                  {t('umbenennen')}
                </Button>
                {m.status === 'aktiv' && (
                  <Button size="sm" variant="outline" disabled={busy} onClick={() => sperren(m)}>
                    {t('sperren')}
                  </Button>
                )}
                {m.status === 'gesperrt' && (
                  <Button size="sm" variant="outline" disabled={busy} onClick={() => void aendern(m.id, { status: 'aktiv' })}>
                    {t('entsperren')}
                  </Button>
                )}
              </div>
            </ListTile>
          ))}
        </div>
      )}

      <ResponsiveModal open={!!umbenennen} onOpenChange={(o) => !o && setUmbenennen(null)} title={t('umbenennen')}>
        <form
          className="space-y-4"
          onSubmit={async (e) => {
            e.preventDefault()
            if (!umbenennen || !neuerName.trim()) return
            if (await aendern(umbenennen.id, { name: neuerName.trim() })) setUmbenennen(null)
          }}
        >
          <div className="space-y-1.5">
            <Label htmlFor="betrieb-team-umbenennen">{t('neuesTeamName')}</Label>
            <Input
              id="betrieb-team-umbenennen"
              value={neuerName}
              maxLength={100}
              onChange={(e) => setNeuerName(e.target.value)}
            />
          </div>
          <Button type="submit" disabled={busy || !neuerName.trim()}>
            {tc('save')}
          </Button>
        </form>
      </ResponsiveModal>
    </>
  )
}

export default function BetriebTeamsPage() {
  return (
    <BetriebShell>
      <TeamsInhalt />
    </BetriebShell>
  )
}
