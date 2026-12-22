'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import {
  BadgeCheck,
  HardDrive,
  Lock,
  LockOpen,
  MoreVertical,
  Pencil,
  Puzzle,
  Search,
  Trash2,
  Undo2,
  UserPlus,
} from 'lucide-react'
import { BetriebShell } from '@/components/betrieb/betrieb-shell'
import {
  BETRIEB_TEAMS_URL,
  TeamStatusBadge,
  jsonAnfrage,
  useTeamAktionen,
  useTeamTexte,
  type TeamAktionen,
} from '@/components/betrieb/team-aktionen'
import { BrandFab } from '@/components/brand-fab'
import { ListSkeleton } from '@/components/list-skeleton'
import { ListTile } from '@/components/list-tile'
import { PageHeader } from '@/components/page-header'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { ResponsiveModal } from '@/components/ui/responsive-modal'
import { ApiQueryError, fetchApiData } from '@/lib/api-query'
import type { BetriebMandant, BetriebMandantTreffer } from '@/lib/betrieb/mandanten'
import { formatDate } from '@/lib/i18n/format'
import { queryKeys } from '@/lib/query-keys'
import { userRoleLabel } from '@/lib/user-role-labels'

const SUCHE_VERZOEGERUNG_MS = 300
/** So viele passende Adressen nennt eine Zeile; weitere nur als Zahl */
const MAX_TREFFER_JE_TEAM = 3

function TeamMenue({ team, aktionen }: { team: BetriebMandant; aktionen: TeamAktionen }) {
  const t = useTranslations('betrieb')
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          aria-label={t('aktionenFuer', { name: team.name })}
          variant="ghost"
          size="icon"
          // Liegt über dem Link, der die ganze Zeile abdeckt
          className="relative z-10 h-8 w-8 shrink-0"
          disabled={aktionen.busy}
        >
          <MoreVertical className="h-4 w-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {team.status === 'aktiv' && (
          <DropdownMenuItem onSelect={() => aktionen.inhaberEinladen(team)}>
            <UserPlus className="h-4 w-4 mr-2" />
            {t('inhaberEinladen')}
          </DropdownMenuItem>
        )}
        <DropdownMenuItem onSelect={() => aktionen.umbenennen(team)}>
          <Pencil className="h-4 w-4 mr-2" />
          {t('umbenennen')}
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => aktionen.lizenzBearbeiten(team)}>
          <BadgeCheck className="h-4 w-4 mr-2" />
          {t('lizenzBearbeiten')}
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => aktionen.moduleBearbeiten(team)}>
          <Puzzle className="h-4 w-4 mr-2" />
          {t('moduleBearbeiten')}
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => aktionen.speicherErmitteln(team)}>
          <HardDrive className="h-4 w-4 mr-2" />
          {t('speicherErmitteln')}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        {team.status === 'aktiv' && (
          <DropdownMenuItem onSelect={() => aktionen.sperren(team)}>
            <Lock className="h-4 w-4 mr-2" />
            {t('sperren')}
          </DropdownMenuItem>
        )}
        {team.status === 'gesperrt' && (
          <DropdownMenuItem onSelect={() => aktionen.entsperren(team)}>
            <LockOpen className="h-4 w-4 mr-2" />
            {t('entsperren')}
          </DropdownMenuItem>
        )}
        {team.status === 'loeschung_angefordert' ? (
          <DropdownMenuItem onSelect={() => aktionen.loeschungZuruecknehmen(team)}>
            <Undo2 className="h-4 w-4 mr-2" />
            {t('loeschungZuruecknehmen')}
          </DropdownMenuItem>
        ) : (
          <DropdownMenuItem
            onSelect={() => aktionen.loeschen(team)}
            className="text-destructive focus:text-destructive"
          >
            <Trash2 className="h-4 w-4 mr-2" />
            {t('loeschen')}
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function TeamZeile({ team: m, aktionen }: { team: BetriebMandantTreffer; aktionen: TeamAktionen }) {
  const t = useTranslations('betrieb')
  const texte = useTeamTexte()
  const treffer = m.treffer ?? []
  const weitere = treffer.length - MAX_TREFFER_JE_TEAM
  return (
    <ListTile className="relative flex items-start justify-between gap-3 transition-colors hover:bg-muted/50 focus-within:ring-2 focus-within:ring-ring">
      <div className="min-w-0">
        <Link
          href={`/betrieb/teams/${encodeURIComponent(m.id)}`}
          prefetch={false}
          className="block truncate font-medium outline-none after:absolute after:inset-0 after:content-['']"
        >
          {m.name}
        </Link>
        {treffer.length > 0 && (
          <p className="text-sm break-words">
            {treffer
              .slice(0, MAX_TREFFER_JE_TEAM)
              .map((p) => t('mitgliedMitRolle', { email: p.email, rolle: userRoleLabel(p.rolle) }))
              .join(', ')}
            {weitere > 0 && ` ${t('weitereTreffer', { anzahl: weitere })}`}
          </p>
        )}
        <p className="text-xs text-muted-foreground">
          <TeamStatusBadge status={m.status} className="mr-2" />
          {t('mitglieder', { anzahl: m.mitglieder })} · {t('erstellt', { datum: formatDate(m.erstellt_am) })}
        </p>
        <p className="text-xs text-muted-foreground">
          {t('lizenz')}: {texte.lizenz(m)}
        </p>
        <p className="text-xs text-muted-foreground">
          {texte.aktivitaet(m)} · {texte.speicher(m, aktionen.altschluessel[m.id])}
          {m.status === 'loeschung_angefordert' && m.loeschen_ab && (
            <span className="ml-2 text-destructive">{t('loeschenAb', { datum: formatDate(m.loeschen_ab) })}</span>
          )}
        </p>
      </div>
      <TeamMenue team={m} aktionen={aktionen} />
    </ListTile>
  )
}

/** Neues Team anlegen; danach direkt auf die Detailseite, wo der Inhaber eingeladen wird */
function NeuesTeamDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useTranslations('betrieb')
  const tc = useTranslations('common')
  const router = useRouter()
  const queryClient = useQueryClient()
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [fehler, setFehler] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    setName('')
    setFehler(null)
  }, [open])

  const anlegen = async () => {
    setBusy(true)
    setFehler(null)
    try {
      const team = await fetchApiData<BetriebMandant>(BETRIEB_TEAMS_URL, jsonAnfrage('POST', { name: name.trim() }))
      void queryClient.invalidateQueries({ queryKey: queryKeys.betrieb.mandanten })
      void queryClient.invalidateQueries({ queryKey: queryKeys.betrieb.protokoll })
      onClose()
      router.push(`/betrieb/teams/${encodeURIComponent(team.id)}`)
    } catch (e) {
      setFehler(e instanceof ApiQueryError ? e.message : tc('saveFailed'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <ResponsiveModal
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title={t('neuesTeam')}
      description={t('neuesTeamHint')}
    >
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault()
          if (name.trim()) void anlegen()
        }}
      >
        <div className="space-y-1.5">
          <Label htmlFor="betrieb-team-name">{t('neuesTeamName')}</Label>
          <Input id="betrieb-team-name" value={name} maxLength={100} onChange={(e) => setName(e.target.value)} />
        </div>
        {fehler && (
          <p className="text-sm text-destructive" role="alert">
            {fehler}
          </p>
        )}
        <Button type="submit" disabled={busy || !name.trim()}>
          {t('anlegen')}
        </Button>
      </form>
    </ResponsiveModal>
  )
}

function TeamsInhalt() {
  const t = useTranslations('betrieb')
  const [eingabe, setEingabe] = useState('')
  const [suche, setSuche] = useState('')
  const [neuOffen, setNeuOffen] = useState(false)
  const aktionen = useTeamAktionen()

  useEffect(() => {
    const timer = setTimeout(() => setSuche(eingabe.trim()), SUCHE_VERZOEGERUNG_MS)
    return () => clearTimeout(timer)
  }, [eingabe])

  const { data, isPending, isError } = useQuery({
    queryKey: queryKeys.betrieb.mandantenSuche(suche),
    queryFn: () =>
      suche
        ? fetchApiData<BetriebMandantTreffer[]>(`${BETRIEB_TEAMS_URL}/suche`, jsonAnfrage('POST', { suche }))
        : fetchApiData<BetriebMandantTreffer[]>(BETRIEB_TEAMS_URL),
    // Beim Tippen die bisherige Liste stehen lassen statt auf Skeletons zu springen
    placeholderData: keepPreviousData,
  })

  return (
    <>
      <PageHeader title={t('navTeams')} subtitle={t('teamsSubtitle')} />

      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          type="search"
          aria-label={t('suche')}
          placeholder={t('suche')}
          value={eingabe}
          maxLength={254}
          autoComplete="off"
          onChange={(e) => setEingabe(e.target.value)}
          className="pl-10"
        />
      </div>

      {aktionen.fehler && (
        <p className="text-sm text-destructive" role="alert">
          {aktionen.fehler}
        </p>
      )}

      {isPending ? (
        <ListSkeleton label={t('teamsLoading')} />
      ) : isError ? (
        <p className="text-sm text-destructive">{t('loadFailed')}</p>
      ) : data.length === 0 ? (
        <p className="text-sm text-muted-foreground" role="status">
          {suche ? t('sucheLeer', { suche }) : t('teamsLeer')}
        </p>
      ) : (
        // Unten Platz, damit der Button die letzte Zeile nicht verdeckt
        <div className="space-y-3 pb-20">
          {data.map((m) => (
            <TeamZeile key={m.id} team={m} aktionen={aktionen} />
          ))}
        </div>
      )}

      <BrandFab onClick={() => setNeuOffen(true)} aria-label={t('neuesTeam')} />
      <NeuesTeamDialog open={neuOffen} onClose={() => setNeuOffen(false)} />
      {aktionen.dialoge}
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
