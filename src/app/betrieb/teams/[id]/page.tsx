'use client'

import type { ReactNode } from 'react'
import { useParams } from 'next/navigation'
import { useQuery } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { HardDrive, KeyRound, Lock, LockOpen, Pencil, Trash2, Undo2, UserPlus } from 'lucide-react'
import { BackLink } from '@/components/back-link'
import { BetriebShell } from '@/components/betrieb/betrieb-shell'
import { BETRIEB_TEAMS_URL, TeamStatusBadge, useTeamAktionen, useTeamTexte } from '@/components/betrieb/team-aktionen'
import { CardGridSkeleton, ListSkeleton } from '@/components/list-skeleton'
import { PageHeader } from '@/components/page-header'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { ApiQueryError, fetchApiData } from '@/lib/api-query'
import type { BetriebMandant, BetriebMitglied } from '@/lib/betrieb/mandanten'
import type { ModulStand } from '@/lib/db/module'
import { formatDate, formatNumber } from '@/lib/i18n/format'
import { kostenMikroText } from '@/lib/kosten-anzeige'
import { queryKeys } from '@/lib/query-keys'
import { userRoleLabel } from '@/lib/user-role-labels'
import { cn } from '@/lib/utils'

/** Abschnitt der Detailseite: Titel, optional eine Aktion rechts, Inhalt */
function Abschnitt({ titel, aktion, children }: { titel: string; aktion?: ReactNode; children: ReactNode }) {
  return (
    <Card>
      <CardHeader className="flex-row flex-wrap items-center justify-between gap-2 space-y-0 pb-4">
        <CardTitle className="text-base">{titel}</CardTitle>
        {aktion}
      </CardHeader>
      <CardContent className="text-sm">{children}</CardContent>
    </Card>
  )
}

function ModulListe({ teamId }: { teamId: string }) {
  const t = useTranslations('betrieb')
  const tm = useTranslations('module')
  const { data, isPending, isError } = useQuery({
    queryKey: queryKeys.betrieb.module(teamId),
    queryFn: () => fetchApiData<ModulStand[]>(`${BETRIEB_TEAMS_URL}/${encodeURIComponent(teamId)}/module`),
  })
  if (isPending) return <ListSkeleton rows={4} label={t('moduleLoading')} />
  if (isError) return <p className="text-destructive">{t('loadFailed')}</p>
  return (
    <ul className="divide-y divide-border">
      {data.map((m) => (
        <li key={m.modul} className="flex items-start justify-between gap-3 py-2 first:pt-0 last:pb-0">
          <div className="min-w-0">
            <p>{tm(`name.${m.modul}`)}</p>
            <p className="text-xs text-muted-foreground">
              {m.aktiv ? t('modulInhaberAn') : t('modulInhaberAus')}
              {!m.verfuegbar && ` · ${t('modulNichtVerfuegbar')}`}
              {m.nutzung &&
                ` · ${t('nutzungMonat', {
                  aufrufe: formatNumber(m.nutzung.aufrufe),
                  kosten: kostenMikroText(m.nutzung.kostenMikroUsd),
                })}`}
            </p>
          </div>
          <span className={cn('shrink-0 text-xs', m.gesperrt ? 'text-accent-orange' : 'text-muted-foreground')}>
            {m.gesperrt ? t('modulGesperrt') : t('modulFreigegeben')}
          </span>
        </li>
      ))}
    </ul>
  )
}

function TeamInhalt({ id }: { id: string }) {
  const t = useTranslations('betrieb')
  const tc = useTranslations('common')
  const texte = useTeamTexte()
  const aktionen = useTeamAktionen()
  const { data, isPending, error } = useQuery({
    queryKey: queryKeys.betrieb.mandant(id),
    queryFn: () =>
      fetchApiData<{ mandant: BetriebMandant; mitglieder: BetriebMitglied[] }>(
        `${BETRIEB_TEAMS_URL}/${encodeURIComponent(id)}`
      ),
    retry: (anzahl, e) => !(e instanceof ApiQueryError && e.status === 404) && anzahl < 2,
  })
  const zurueck = <BackLink href="/betrieb" variant="icon" label={t('zurueckZuTeams')} />

  if (!data) {
    return (
      <>
        <PageHeader title={t('team')} leading={zurueck} />
        {isPending ? (
          <CardGridSkeleton label={t('teamLoading')} />
        ) : (
          <p className="text-sm text-destructive" role="alert">
            {error instanceof ApiQueryError && error.status === 404 ? t('teamNichtGefunden') : t('loadFailed')}
          </p>
        )}
      </>
    )
  }

  const { mandant: team, mitglieder } = data
  const { busy } = aktionen
  return (
    <>
      <PageHeader title={team.name} leading={zurueck} />

      {aktionen.fehler && (
        <p className="text-sm text-destructive" role="alert">
          {aktionen.fehler}
        </p>
      )}

      <div className="grid items-start gap-4 lg:grid-cols-2">
        <div className="space-y-4">
          <Abschnitt titel={t('ueberblick')} aktion={<TeamStatusBadge status={team.status} />}>
            {team.status === 'loeschung_angefordert' && team.loeschen_ab && (
              <p className="text-destructive">{t('teamLoeschenAb', { datum: formatDate(team.loeschen_ab) })}</p>
            )}
            <p>{t('teamErstellt', { datum: formatDate(team.erstellt_am) })}</p>
            <p>
              {team.zuletzt_aktiv
                ? t('teamZuletztAktiv', { datum: formatDate(team.zuletzt_aktiv) })
                : t('teamNieAktiv')}
            </p>
          </Abschnitt>

          <Abschnitt
            titel={t('mitgliederTitel', { anzahl: mitglieder.length })}
            aktion={
              team.status === 'aktiv' && (
                <Button size="sm" disabled={busy} onClick={() => aktionen.inhaberEinladen(team)}>
                  <UserPlus className="h-4 w-4 mr-2" />
                  {t('inhaberEinladen')}
                </Button>
              )
            }
          >
            {mitglieder.length === 0 ? (
              <p className="text-muted-foreground">{t('mitgliederLeer')}</p>
            ) : (
              <ul className="divide-y divide-border">
                {mitglieder.map((p) => (
                  <li key={p.id} className="flex items-center justify-between gap-3 py-2 first:pt-0 last:pb-0">
                    <span className="min-w-0 break-all">{p.email}</span>
                    <span className="flex shrink-0 items-center gap-2 text-xs text-muted-foreground">
                      {userRoleLabel(p.rolle)}
                      <Button
                        size="icon"
                        variant="ghost"
                        className="h-8 w-8"
                        disabled={busy}
                        title={t('passwortZuruecksetzen')}
                        aria-label={t('passwortZuruecksetzenFuer', { email: p.email })}
                        onClick={() => aktionen.passwortZuruecksetzen(team, p)}
                      >
                        <KeyRound className="h-4 w-4" />
                      </Button>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Abschnitt>

          <Abschnitt
            titel={t('lizenz')}
            aktion={
              <Button
                size="sm"
                variant="outline"
                disabled={busy}
                aria-label={t('lizenzBearbeiten')}
                onClick={() => aktionen.lizenzBearbeiten(team)}
              >
                <Pencil className="h-4 w-4 mr-2" />
                {tc('edit')}
              </Button>
            }
          >
            <p>{texte.lizenz(team)}</p>
          </Abschnitt>

          <Abschnitt
            titel={t('speicherTitel')}
            aktion={
              <Button size="sm" variant="outline" disabled={busy} onClick={() => aktionen.speicherErmitteln(team)}>
                <HardDrive className="h-4 w-4 mr-2" />
                {t('speicherErmitteln')}
              </Button>
            }
          >
            <p>{texte.speicher(team, aktionen.altschluessel[team.id])}</p>
          </Abschnitt>
        </div>

        <div className="space-y-4">
          <Abschnitt
            titel={t('moduleBearbeiten')}
            aktion={
              <Button
                size="sm"
                variant="outline"
                disabled={busy}
                aria-label={t('moduleAktion')}
                onClick={() => aktionen.moduleBearbeiten(team)}
              >
                <Pencil className="h-4 w-4 mr-2" />
                {tc('edit')}
              </Button>
            }
          >
            <ModulListe teamId={team.id} />
          </Abschnitt>

          <Abschnitt titel={t('verwaltung')}>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="outline" disabled={busy} onClick={() => aktionen.umbenennen(team)}>
                <Pencil className="h-4 w-4 mr-2" />
                {t('umbenennen')}
              </Button>
              {team.status === 'aktiv' && (
                <Button size="sm" variant="outline" disabled={busy} onClick={() => aktionen.sperren(team)}>
                  <Lock className="h-4 w-4 mr-2" />
                  {t('sperren')}
                </Button>
              )}
              {team.status === 'gesperrt' && (
                <Button size="sm" variant="outline" disabled={busy} onClick={() => aktionen.entsperren(team)}>
                  <LockOpen className="h-4 w-4 mr-2" />
                  {t('entsperren')}
                </Button>
              )}
              {team.status === 'loeschung_angefordert' ? (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() => aktionen.loeschungZuruecknehmen(team)}
                >
                  <Undo2 className="h-4 w-4 mr-2" />
                  {t('loeschungZuruecknehmen')}
                </Button>
              ) : (
                <Button
                  size="sm"
                  variant="outline"
                  className="text-destructive hover:text-destructive"
                  disabled={busy}
                  onClick={() => aktionen.loeschen(team)}
                >
                  <Trash2 className="h-4 w-4 mr-2" />
                  {t('loeschen')}
                </Button>
              )}
            </div>
          </Abschnitt>
        </div>
      </div>

      {aktionen.dialoge}
    </>
  )
}

/** Detailseite eines Teams im Betriebsbereich (#502) – Abschnitte als Grundlage für den Ausbau */
export default function BetriebTeamPage() {
  const { id } = useParams<{ id: string }>()
  return (
    <BetriebShell>
      <TeamInhalt id={decodeURIComponent(id)} />
    </BetriebShell>
  )
}
