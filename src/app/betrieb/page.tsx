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
import { CalendarDatePicker } from '@/components/ui/calendar-date-picker'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { BadgeCheck, HardDrive, Lock, LockOpen, MoreVertical, Pencil, Puzzle, Trash2, Undo2, UserPlus } from 'lucide-react'
import { TeamModuleDialog } from '@/components/betrieb/team-module-dialog'
import { ApiQueryError, fetchApiData } from '@/lib/api-query'
import { LOESCHFRIST_TAGE, type BetriebMandant } from '@/lib/betrieb/mandanten'
import { formatDate, formatNumber } from '@/lib/i18n/format'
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
  const [lizenzTeam, setLizenzTeam] = useState<BetriebMandant | null>(null)
  const [lizenz, setLizenz] = useState({ name: '', bis: '' })
  const [inhaberTeam, setInhaberTeam] = useState<BetriebMandant | null>(null)
  const [inhaberName, setInhaberName] = useState('')
  const [einladungsLink, setEinladungsLink] = useState<string | null>(null)
  const [linkKopiert, setLinkKopiert] = useState(false)
  const [modulTeam, setModulTeam] = useState<{ id: string; name: string } | null>(null)
  const [bestaetigen, setBestaetigen] = useState<{ art: 'sperren' | 'loeschen'; team: BetriebMandant } | null>(null)
  const [altschluessel, setAltschluessel] = useState<Record<string, number>>({})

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

  const json = (method: string, body?: unknown) => ({
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const teamUrl = (m: BetriebMandant, pfad: string) => `${URL}/${encodeURIComponent(m.id)}/${pfad}`

  const lizenzSpeichern = async () => {
    if (!lizenzTeam) return
    const ok = await ausfuehren(() =>
      fetchApiData(teamUrl(lizenzTeam, 'lizenz'), json('PUT', { lizenz: lizenz.name.trim() || null, lizenz_bis: lizenz.bis || null }))
    )
    if (ok) setLizenzTeam(null)
  }

  const inhaberEinladen = async () => {
    if (!inhaberTeam || !inhaberName.trim()) return
    setBusy(true)
    setFehler(null)
    try {
      const d = await fetchApiData<{ link: string }>(teamUrl(inhaberTeam, 'inhaber'), json('POST', { name: inhaberName.trim() }))
      setEinladungsLink(d.link)
      await neuLaden()
    } catch (e) {
      setFehler(e instanceof ApiQueryError ? e.message : tc('saveFailed'))
    } finally {
      setBusy(false)
    }
  }

  const speicherErmitteln = (m: BetriebMandant) =>
    ausfuehren(async () => {
      const d = await fetchApiData<{ altschluessel: number }>(teamUrl(m, 'speicher'), json('POST'))
      setAltschluessel((a) => ({ ...a, [m.id]: d.altschluessel }))
    })

  const bestaetigt = async () => {
    if (!bestaetigen) return
    const { art, team } = bestaetigen
    const ok =
      art === 'loeschen'
        ? await ausfuehren(() => fetchApiData(teamUrl(team, 'loeschung'), json('POST')))
        : await aendern(team.id, { status: 'gesperrt' })
    if (ok !== false) setBestaetigen(null)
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
            <ListTile key={m.id} className="flex items-start justify-between gap-3">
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
                <p className="text-xs text-muted-foreground">
                  {t('lizenz')}: {m.lizenz ?? t('lizenzKeine')}
                  {m.lizenz_bis ? ` ${t('lizenzBis', { datum: formatDate(m.lizenz_bis) })}` : ''}
                </p>
                <p className="text-xs text-muted-foreground">
                  {m.zuletzt_aktiv ? t('zuletztAktiv', { datum: formatDate(m.zuletzt_aktiv) }) : t('nieAktiv')}
                  {' · '}
                  {m.speicher_stand && m.speicher_bytes !== null
                    ? t('speicher', {
                        groesse: formatNumber(m.speicher_bytes / 1_000_000, {
                          style: 'unit',
                          unit: 'megabyte',
                          maximumFractionDigits: 1,
                        }),
                        dateien: m.speicher_dateien ?? 0,
                        datum: formatDate(m.speicher_stand),
                      })
                    : t('speicherUnbekannt')}
                  {altschluessel[m.id] ? ` ${t('speicherAltschluessel', { anzahl: altschluessel[m.id] ?? 0 })}` : ''}
                  {m.status === 'loeschung_angefordert' && m.loeschen_ab && (
                    <span className="ml-2 text-destructive">{t('loeschenAb', { datum: formatDate(m.loeschen_ab) })}</span>
                  )}
                </p>
              </div>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    aria-label={t('aktionenFuer', { name: m.name })}
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8 shrink-0"
                    disabled={busy}
                  >
                    <MoreVertical className="h-4 w-4" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  {m.status === 'aktiv' && (
                    <DropdownMenuItem
                      onSelect={() => {
                        setInhaberTeam(m)
                        setInhaberName('')
                        setEinladungsLink(null)
                        setLinkKopiert(false)
                      }}
                    >
                      <UserPlus className="h-4 w-4 mr-2" />
                      {t('inhaberEinladen')}
                    </DropdownMenuItem>
                  )}
                  <DropdownMenuItem
                    onSelect={() => {
                      setUmbenennen(m)
                      setNeuerName(m.name)
                    }}
                  >
                    <Pencil className="h-4 w-4 mr-2" />
                    {t('umbenennen')}
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onSelect={() => {
                      setLizenzTeam(m)
                      setLizenz({ name: m.lizenz ?? '', bis: m.lizenz_bis ?? '' })
                    }}
                  >
                    <BadgeCheck className="h-4 w-4 mr-2" />
                    {t('lizenzBearbeiten')}
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => setModulTeam({ id: m.id, name: m.name })}>
                    <Puzzle className="h-4 w-4 mr-2" />
                    {t('moduleBearbeiten')}
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => void speicherErmitteln(m)}>
                    <HardDrive className="h-4 w-4 mr-2" />
                    {t('speicherErmitteln')}
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  {m.status === 'aktiv' && (
                    <DropdownMenuItem onSelect={() => setBestaetigen({ art: 'sperren', team: m })}>
                      <Lock className="h-4 w-4 mr-2" />
                      {t('sperren')}
                    </DropdownMenuItem>
                  )}
                  {m.status === 'gesperrt' && (
                    <DropdownMenuItem onSelect={() => void aendern(m.id, { status: 'aktiv' })}>
                      <LockOpen className="h-4 w-4 mr-2" />
                      {t('entsperren')}
                    </DropdownMenuItem>
                  )}
                  {m.status === 'loeschung_angefordert' ? (
                    <DropdownMenuItem
                      onSelect={() => void ausfuehren(() => fetchApiData(teamUrl(m, 'loeschung'), json('DELETE')))}
                    >
                      <Undo2 className="h-4 w-4 mr-2" />
                      {t('loeschungZuruecknehmen')}
                    </DropdownMenuItem>
                  ) : (
                    <DropdownMenuItem
                      onSelect={() => setBestaetigen({ art: 'loeschen', team: m })}
                      className="text-destructive focus:text-destructive"
                    >
                      <Trash2 className="h-4 w-4 mr-2" />
                      {t('loeschen')}
                    </DropdownMenuItem>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            </ListTile>
          ))}
        </div>
      )}

      <TeamModuleDialog team={modulTeam} onClose={() => setModulTeam(null)} />

      <ConfirmDialog
        open={!!bestaetigen}
        onOpenChange={(o) => !o && setBestaetigen(null)}
        title={bestaetigen?.art === 'loeschen' ? t('loeschenTitel') : t('sperrenTitel')}
        description={
          !bestaetigen
            ? ''
            : bestaetigen.art === 'loeschen'
              ? t('loeschenConfirm', { name: bestaetigen.team.name, tage: LOESCHFRIST_TAGE })
              : t('sperrenConfirm', { name: bestaetigen.team.name })
        }
        confirmLabel={bestaetigen?.art === 'loeschen' ? t('loeschenTitel') : t('sperren')}
        loadingLabel={tc('saving')}
        variant="destructive"
        isLoading={busy}
        onConfirm={bestaetigt}
      />

      <ResponsiveModal open={!!lizenzTeam} onOpenChange={(o) => !o && setLizenzTeam(null)} title={t('lizenzBearbeiten')}>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault()
            void lizenzSpeichern()
          }}
        >
          <div className="space-y-1.5">
            <Label htmlFor="betrieb-lizenz">{t('lizenzName')}</Label>
            <Input
              id="betrieb-lizenz"
              value={lizenz.name}
              maxLength={50}
              onChange={(e) => setLizenz((l) => ({ ...l, name: e.target.value }))}
            />
          </div>
          <div className="space-y-1.5">
            <Label>{t('lizenzAblauf')}</Label>
            <div className="flex flex-wrap items-center gap-2">
              <CalendarDatePicker
                value={lizenz.bis}
                onChange={(ymd) => setLizenz((l) => ({ ...l, bis: ymd }))}
                placeholder={tc('optional')}
                dialogTitle={t('lizenzAblauf')}
              />
              {lizenz.bis && (
                <Button type="button" size="sm" variant="ghost" onClick={() => setLizenz((l) => ({ ...l, bis: '' }))}>
                  {t('lizenzAblaufEntfernen')}
                </Button>
              )}
            </div>
          </div>
          <Button type="submit" disabled={busy}>
            {tc('save')}
          </Button>
        </form>
      </ResponsiveModal>

      <ResponsiveModal
        open={!!inhaberTeam}
        onOpenChange={(o) => !o && setInhaberTeam(null)}
        title={t('inhaberEinladen')}
        description={t('inhaberHint')}
      >
        {einladungsLink ? (
          <div className="space-y-3">
            <Label htmlFor="betrieb-einladungslink">{t('einladungLink')}</Label>
            <Input id="betrieb-einladungslink" readOnly value={einladungsLink} onFocus={(e) => e.target.select()} />
            <Button
              type="button"
              onClick={async () => {
                await navigator.clipboard.writeText(einladungsLink)
                setLinkKopiert(true)
              }}
            >
              {linkKopiert ? t('linkKopiert') : t('linkKopieren')}
            </Button>
          </div>
        ) : (
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault()
              void inhaberEinladen()
            }}
          >
            <div className="space-y-1.5">
              <Label htmlFor="betrieb-inhaber-name">{t('inhaberName')}</Label>
              <Input
                id="betrieb-inhaber-name"
                value={inhaberName}
                maxLength={100}
                onChange={(e) => setInhaberName(e.target.value)}
              />
            </div>
            <Button type="submit" disabled={busy || !inhaberName.trim()}>
              {t('einladungErstellen')}
            </Button>
          </form>
        )}
      </ResponsiveModal>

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
