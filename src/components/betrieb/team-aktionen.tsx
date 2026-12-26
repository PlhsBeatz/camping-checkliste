'use client'

import { useState, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { TeamModuleDialog } from '@/components/betrieb/team-module-dialog'
import { Button } from '@/components/ui/button'
import { CalendarDatePicker } from '@/components/ui/calendar-date-picker'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { ResponsiveModal } from '@/components/ui/responsive-modal'
import { ApiQueryError, fetchApiData } from '@/lib/api-query'
import { LOESCHFRIST_TAGE, type BetriebMandant, type BetriebMitglied } from '@/lib/betrieb/mandanten'
import { formatDate, formatNumber } from '@/lib/i18n/format'
import { queryKeys } from '@/lib/query-keys'
import { cn } from '@/lib/utils'

export const BETRIEB_TEAMS_URL = '/api/betrieb/mandanten'

export const jsonAnfrage = (method: string, body?: unknown): RequestInit => ({
  method,
  headers: { 'Content-Type': 'application/json' },
  body: body === undefined ? undefined : JSON.stringify(body),
})

type Dialog =
  | { art: 'umbenennen' | 'lizenz' | 'inhaber' | 'module' | 'sperren' | 'loeschen'; team: BetriebMandant }
  | { art: 'passwort'; team: BetriebMandant; mitglied: BetriebMitglied }
  | null

/** Ergebnis von „Passwort zurücksetzen“ (#535) */
type PasswortLink = { perEmail: true } | { perEmail: false; pfad: string }

/**
 * Aktionen des Betreibers an einem Team samt Dialogen (#410, #502) – gemeinsam für Übersicht und
 * Detailseite. `dialoge` einmal in der Seite rendern, `fehler` dort anzeigen.
 */
export function useTeamAktionen() {
  const t = useTranslations('betrieb')
  const tc = useTranslations('common')
  const queryClient = useQueryClient()
  const [busy, setBusy] = useState(false)
  const [fehler, setFehler] = useState<string | null>(null)
  const [dialog, setDialog] = useState<Dialog>(null)
  const [name, setName] = useState('')
  const [lizenz, setLizenz] = useState({ name: '', bis: '' })
  const [einladungsLink, setEinladungsLink] = useState<string | null>(null)
  const [linkKopiert, setLinkKopiert] = useState(false)
  const [passwortLink, setPasswortLink] = useState<PasswortLink | null>(null)
  const [altschluessel, setAltschluessel] = useState<Record<string, number>>({})

  const ausfuehren = async (fn: () => Promise<unknown>) => {
    setBusy(true)
    setFehler(null)
    try {
      await fn()
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.betrieb.mandanten }),
        queryClient.invalidateQueries({ queryKey: queryKeys.betrieb.protokoll }),
      ])
      return true
    } catch (e) {
      setFehler(e instanceof ApiQueryError ? e.message : tc('saveFailed'))
      return false
    } finally {
      setBusy(false)
    }
  }

  const teamUrl = (team: BetriebMandant, pfad = '') => `${BETRIEB_TEAMS_URL}/${encodeURIComponent(team.id)}${pfad}`
  const aendern = (team: BetriebMandant, aenderung: { name?: string; status?: 'aktiv' | 'gesperrt' }) =>
    ausfuehren(() => fetchApiData(teamUrl(team), jsonAnfrage('PATCH', aenderung)))

  const oeffnen = (d: NonNullable<Dialog>) => {
    setFehler(null)
    setDialog(d)
  }
  const schliessen = () => {
    setFehler(null)
    setDialog(null)
  }
  const offen = (art: NonNullable<Dialog>['art']) => dialog?.art === art

  const umbenennenSpeichern = async () => {
    if (!dialog || !name.trim()) return
    if (await aendern(dialog.team, { name: name.trim() })) setDialog(null)
  }

  const lizenzSpeichern = async () => {
    if (!dialog) return
    const ok = await ausfuehren(() =>
      fetchApiData(
        teamUrl(dialog.team, '/lizenz'),
        jsonAnfrage('PUT', { lizenz: lizenz.name.trim() || null, lizenz_bis: lizenz.bis || null })
      )
    )
    if (ok) setDialog(null)
  }

  const inhaberEinladen = async () => {
    if (!dialog || !name.trim()) return
    await ausfuehren(async () => {
      const d = await fetchApiData<{ link: string }>(
        teamUrl(dialog.team, '/inhaber'),
        jsonAnfrage('POST', { name: name.trim() })
      )
      setEinladungsLink(d.link)
    })
  }

  const passwortLinkErstellen = async () => {
    if (dialog?.art !== 'passwort') return
    await ausfuehren(async () => {
      setPasswortLink(
        await fetchApiData<PasswortLink>(
          teamUrl(dialog.team, `/mitglieder/${encodeURIComponent(dialog.mitglied.id)}/passwort-link`),
          jsonAnfrage('POST')
        )
      )
    })
  }

  // Der Bestätigungsdialog schließt sich danach selbst; ein Fehler steht dann auf der Seite
  const bestaetigt = async () => {
    if (!dialog) return
    if (dialog.art === 'loeschen') await ausfuehren(() => fetchApiData(teamUrl(dialog.team, '/loeschung'), jsonAnfrage('POST')))
    else await aendern(dialog.team, { status: 'gesperrt' })
  }

  const dialogFehler = fehler && (
    <p className="text-sm text-destructive" role="alert">
      {fehler}
    </p>
  )

  const passwortEmail = dialog?.art === 'passwort' ? dialog.mitglied.email : ''
  const passwortUrl = passwortLink?.perEmail === false ? `${window.location.origin}${passwortLink.pfad}` : null

  const dialoge: ReactNode = (
    <>
      <TeamModuleDialog team={dialog?.art === 'module' ? dialog.team : null} onClose={schliessen} />

      <ConfirmDialog
        open={offen('sperren') || offen('loeschen')}
        onOpenChange={(o) => !o && setDialog(null)}
        title={offen('loeschen') ? t('loeschenTitel') : t('sperrenTitel')}
        description={
          !dialog
            ? ''
            : dialog.art === 'loeschen'
              ? t('loeschenConfirm', { name: dialog.team.name, tage: LOESCHFRIST_TAGE })
              : t('sperrenConfirm', { name: dialog.team.name })
        }
        confirmLabel={offen('loeschen') ? t('loeschenTitel') : t('sperren')}
        loadingLabel={tc('saving')}
        variant="destructive"
        isLoading={busy}
        onConfirm={bestaetigt}
      />

      <ResponsiveModal open={offen('lizenz')} onOpenChange={(o) => !o && schliessen()} title={t('lizenzBearbeiten')}>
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
          {dialogFehler}
          <Button type="submit" disabled={busy}>
            {tc('save')}
          </Button>
        </form>
      </ResponsiveModal>

      <ResponsiveModal
        open={offen('inhaber')}
        onOpenChange={(o) => !o && schliessen()}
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
              <Input id="betrieb-inhaber-name" value={name} maxLength={100} onChange={(e) => setName(e.target.value)} />
            </div>
            {dialogFehler}
            <Button type="submit" disabled={busy || !name.trim()}>
              {t('einladungErstellen')}
            </Button>
          </form>
        )}
      </ResponsiveModal>

      <ResponsiveModal
        open={offen('passwort')}
        onOpenChange={(o) => !o && schliessen()}
        title={t('passwortZuruecksetzen')}
        description={passwortLink ? undefined : t('passwortHint', { email: passwortEmail })}
      >
        {passwortUrl ? (
          <div className="space-y-3">
            <p className="text-sm">{t('passwortLinkHinweis', { email: passwortEmail })}</p>
            <Label htmlFor="betrieb-passwortlink">{t('passwortLinkWeitergeben')}</Label>
            <Input id="betrieb-passwortlink" readOnly value={passwortUrl} onFocus={(e) => e.target.select()} />
            <Button
              type="button"
              onClick={async () => {
                await navigator.clipboard.writeText(passwortUrl)
                setLinkKopiert(true)
              }}
            >
              {linkKopiert ? t('linkKopiert') : t('linkKopieren')}
            </Button>
          </div>
        ) : passwortLink ? (
          <p role="status" className="text-sm">
            {t('passwortLinkGesendet', { email: passwortEmail })}
          </p>
        ) : (
          <div className="space-y-4">
            {dialogFehler}
            <Button type="button" disabled={busy} onClick={() => void passwortLinkErstellen()}>
              {t('passwortLinkErstellen')}
            </Button>
          </div>
        )}
      </ResponsiveModal>

      <ResponsiveModal open={offen('umbenennen')} onOpenChange={(o) => !o && schliessen()} title={t('umbenennen')}>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault()
            void umbenennenSpeichern()
          }}
        >
          <div className="space-y-1.5">
            <Label htmlFor="betrieb-team-umbenennen">{t('neuesTeamName')}</Label>
            <Input id="betrieb-team-umbenennen" value={name} maxLength={100} onChange={(e) => setName(e.target.value)} />
          </div>
          {dialogFehler}
          <Button type="submit" disabled={busy || !name.trim()}>
            {tc('save')}
          </Button>
        </form>
      </ResponsiveModal>
    </>
  )

  return {
    busy,
    /** Fehler einer Aktion ohne offenen Dialog (im Dialog steht er dort) */
    fehler: dialog ? null : fehler,
    /** Dateien ohne Team-Präfix je Team, sobald der Speicher ermittelt wurde */
    altschluessel,
    dialoge,
    umbenennen: (team: BetriebMandant) => {
      setName(team.name)
      oeffnen({ art: 'umbenennen', team })
    },
    lizenzBearbeiten: (team: BetriebMandant) => {
      setLizenz({ name: team.lizenz ?? '', bis: team.lizenz_bis ?? '' })
      oeffnen({ art: 'lizenz', team })
    },
    inhaberEinladen: (team: BetriebMandant) => {
      setName('')
      setEinladungsLink(null)
      setLinkKopiert(false)
      oeffnen({ art: 'inhaber', team })
    },
    passwortZuruecksetzen: (team: BetriebMandant, mitglied: BetriebMitglied) => {
      setPasswortLink(null)
      setLinkKopiert(false)
      oeffnen({ art: 'passwort', team, mitglied })
    },
    moduleBearbeiten: (team: BetriebMandant) => oeffnen({ art: 'module', team }),
    sperren: (team: BetriebMandant) => oeffnen({ art: 'sperren', team }),
    entsperren: (team: BetriebMandant) => void aendern(team, { status: 'aktiv' }),
    loeschen: (team: BetriebMandant) => oeffnen({ art: 'loeschen', team }),
    loeschungZuruecknehmen: (team: BetriebMandant) =>
      void ausfuehren(() => fetchApiData(teamUrl(team, '/loeschung'), jsonAnfrage('DELETE'))),
    speicherErmitteln: (team: BetriebMandant) =>
      void ausfuehren(async () => {
        const d = await fetchApiData<{ altschluessel: number }>(teamUrl(team, '/speicher'), jsonAnfrage('POST'))
        setAltschluessel((a) => ({ ...a, [team.id]: d.altschluessel }))
      }),
  }
}

export type TeamAktionen = ReturnType<typeof useTeamAktionen>

export function TeamStatusBadge({ status, className }: { status: BetriebMandant['status']; className?: string }) {
  const t = useTranslations('betrieb')
  return (
    <span
      className={cn(
        'rounded-full px-2 py-0.5 text-xs',
        status === 'aktiv' ? 'bg-brand-muted text-brand-heading' : 'bg-muted text-accent-orange',
        className
      )}
    >
      {t(`status.${status}`)}
    </span>
  )
}

/** „keine Lizenz“ bzw. „Standard bis 01.02.2027“ */
export function useTeamTexte() {
  const t = useTranslations('betrieb')
  return {
    lizenz: (m: BetriebMandant) =>
      `${m.lizenz ?? t('lizenzKeine')}${m.lizenz_bis ? ` ${t('lizenzBis', { datum: formatDate(m.lizenz_bis) })}` : ''}`,
    aktivitaet: (m: BetriebMandant) =>
      m.zuletzt_aktiv ? t('zuletztAktiv', { datum: formatDate(m.zuletzt_aktiv) }) : t('nieAktiv'),
    speicher: (m: BetriebMandant, altschluessel = 0) =>
      (m.speicher_stand && m.speicher_bytes !== null
        ? t('speicher', {
            groesse: formatNumber(m.speicher_bytes / 1_000_000, {
              style: 'unit',
              unit: 'megabyte',
              maximumFractionDigits: 1,
            }),
            dateien: m.speicher_dateien ?? 0,
            datum: formatDate(m.speicher_stand),
          })
        : t('speicherUnbekannt')) + (altschluessel > 0 ? ` ${t('speicherAltschluessel', { anzahl: altschluessel })}` : ''),
  }
}
