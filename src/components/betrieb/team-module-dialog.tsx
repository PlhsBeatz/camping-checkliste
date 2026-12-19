'use client'

import { useEffect, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { ResponsiveModal } from '@/components/ui/responsive-modal'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { ListSkeleton } from '@/components/list-skeleton'
import { ApiQueryError, fetchApiData } from '@/lib/api-query'
import { queryKeys } from '@/lib/query-keys'
import { formatNumber } from '@/lib/i18n/format'
import { kostenMikroText } from '@/lib/kosten-anzeige'
import type { ModulStand } from '@/lib/db/module'
import type { Modul } from '@/lib/module'

interface Entwurf {
  gesperrt: boolean
  aufrufe: string
  kostenUsd: string
}

const zahlOderNull = (s: string, faktor = 1): number | null => {
  const t = s.trim().replace(',', '.')
  if (!t) return null
  const n = Number(t)
  return Number.isFinite(n) && n >= 0 ? Math.round(n * faktor) : null
}

/** Betriebsbereich (#255): Module eines Teams sperren/freigeben und Kontingente setzen */
export function TeamModuleDialog({ team, onClose }: { team: { id: string; name: string } | null; onClose: () => void }) {
  const t = useTranslations('betrieb')
  const tm = useTranslations('module')
  const tc = useTranslations('common')
  const queryClient = useQueryClient()
  const [entwurf, setEntwurf] = useState<Partial<Record<Modul, Entwurf>>>({})
  const [busy, setBusy] = useState(false)
  const [fehler, setFehler] = useState<string | null>(null)
  const url = team ? `/api/betrieb/mandanten/${encodeURIComponent(team.id)}/module` : ''
  const { data, isPending, isError } = useQuery({
    queryKey: queryKeys.betrieb.module(team?.id ?? ''),
    queryFn: () => fetchApiData<ModulStand[]>(url),
    enabled: !!team,
  })

  useEffect(() => {
    if (!data) return
    setEntwurf(
      Object.fromEntries(
        data.map((m) => [
          m.modul,
          {
            gesperrt: m.gesperrt,
            aufrufe: m.kontingent?.aufrufe != null ? String(m.kontingent.aufrufe) : '',
            kostenUsd: m.kontingent?.kostenMikroUsd != null ? String(m.kontingent.kostenMikroUsd / 1_000_000) : '',
          },
        ])
      )
    )
    setFehler(null)
  }, [data])

  const speichern = async () => {
    if (!data) return
    setBusy(true)
    setFehler(null)
    try {
      const neu = await fetchApiData<ModulStand[]>(url, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          module: data.map((m) => {
            const e = entwurf[m.modul]
            return {
              modul: m.modul,
              gesperrt: e?.gesperrt ?? m.gesperrt,
              ...(m.kontingent
                ? {
                    kontingent: {
                      aufrufe: zahlOderNull(e?.aufrufe ?? ''),
                      kostenMikroUsd: zahlOderNull(e?.kostenUsd ?? '', 1_000_000),
                    },
                  }
                : {}),
            }
          }),
        }),
      })
      queryClient.setQueryData(queryKeys.betrieb.module(team!.id), neu)
      void queryClient.invalidateQueries({ queryKey: queryKeys.betrieb.nutzung })
      onClose()
    } catch (e) {
      setFehler(e instanceof ApiQueryError ? e.message : tc('saveFailed'))
    } finally {
      setBusy(false)
    }
  }

  const setze = (modul: Modul, teil: Partial<Entwurf>) =>
    setEntwurf((alt) => ({ ...alt, [modul]: { ...(alt[modul] as Entwurf), ...teil } }))

  return (
    <ResponsiveModal
      open={!!team}
      onOpenChange={(o) => !o && onClose()}
      title={team ? `${t('moduleBearbeiten')} – ${team.name}` : t('moduleBearbeiten')}
      description={t('moduleHint')}
    >
      {isPending ? (
        <ListSkeleton rows={5} label={t('moduleBearbeiten')} />
      ) : isError || !data ? (
        <p className="text-sm text-destructive">{tc('loadFailed')}</p>
      ) : (
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault()
            void speichern()
          }}
        >
          <ul className="divide-y divide-border">
            {data.map((m) => {
              const e = entwurf[m.modul]
              return (
                <li key={m.modul} className="space-y-2 py-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <Label htmlFor={`sperre-${m.modul}`} className="font-medium">
                        {tm(`name.${m.modul}`)}
                      </Label>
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
                    <div className="flex shrink-0 items-center gap-2 text-xs text-muted-foreground">
                      {t('modulFreigegeben')}
                      <Switch
                        id={`sperre-${m.modul}`}
                        checked={!(e?.gesperrt ?? m.gesperrt)}
                        onCheckedChange={(v) => setze(m.modul, { gesperrt: !v })}
                      />
                    </div>
                  </div>
                  {m.kontingent && (
                    <div className="grid grid-cols-2 gap-2">
                      <div className="space-y-1">
                        <Label htmlFor={`aufrufe-${m.modul}`} className="text-xs">
                          {t('kontingentAufrufe')}
                        </Label>
                        <Input
                          id={`aufrufe-${m.modul}`}
                          inputMode="numeric"
                          placeholder={t('ohneGrenze')}
                          value={e?.aufrufe ?? ''}
                          onChange={(ev) => setze(m.modul, { aufrufe: ev.target.value })}
                        />
                      </div>
                      <div className="space-y-1">
                        <Label htmlFor={`kosten-${m.modul}`} className="text-xs">
                          {t('kontingentKostenUsd')}
                        </Label>
                        <Input
                          id={`kosten-${m.modul}`}
                          inputMode="decimal"
                          placeholder={t('ohneGrenze')}
                          value={e?.kostenUsd ?? ''}
                          onChange={(ev) => setze(m.modul, { kostenUsd: ev.target.value })}
                        />
                      </div>
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
          {fehler && <p className="text-sm text-destructive">{fehler}</p>}
          <Button type="submit" disabled={busy}>
            {busy ? tc('saving') : tc('save')}
          </Button>
        </form>
      )}
    </ResponsiveModal>
  )
}
