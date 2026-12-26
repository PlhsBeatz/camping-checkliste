'use client'

import { useQuery } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { BetriebShell } from '@/components/betrieb/betrieb-shell'
import { PageHeader } from '@/components/page-header'
import { ListTile } from '@/components/list-tile'
import { ListSkeleton } from '@/components/list-skeleton'
import { fetchApiData } from '@/lib/api-query'
import type { ProtokollEintrag } from '@/lib/betrieb/protokoll'
import { formatDateTime } from '@/lib/i18n/format'
import { queryKeys } from '@/lib/query-keys'

function ProtokollInhalt() {
  const t = useTranslations('betrieb')
  const { data, isPending, isError } = useQuery({
    queryKey: queryKeys.betrieb.protokoll,
    queryFn: () => fetchApiData<ProtokollEintrag[]>('/api/betrieb/protokoll'),
  })

  return (
    <>
      <PageHeader title={t('navProtokoll')} subtitle={t('protokollSubtitle')} />
      {isPending ? (
        <ListSkeleton label={t('navProtokoll')} />
      ) : isError ? (
        <p className="text-sm text-destructive">{t('loadFailed')}</p>
      ) : data.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('protokollLeer')}</p>
      ) : (
        <div className="space-y-2">
          {data.map((e) => (
            <ListTile key={e.id} className="space-y-0.5">
              <p className="text-sm font-medium">
                {t(`aktion.${e.aktion}`)}
                {' · '}
                {e.mandant_name ?? t('geloeschtesTeam')}
              </p>
              {e.aktion === 'mandant_geloescht' && e.details && (
                <p className="text-xs text-muted-foreground">
                  {String(e.details.name ?? '')}
                  {' · '}
                  {t('geloeschtDetail', { tabellen: Number(e.details.tabellen ?? 0), dateien: Number(e.details.dateien ?? 0) })}
                </p>
              )}
              {e.aktion === 'mandant_umbenannt' && e.details && (
                <p className="text-xs text-muted-foreground">
                  {t('umbenanntDetail', { alt: String(e.details.alt ?? ''), neu: String(e.details.neu ?? '') })}
                </p>
              )}
              {e.aktion === 'passwort_link_erstellt' && e.details && (
                <p className="text-xs text-muted-foreground">
                  {t(e.details.weg === 'email' ? 'passwortLinkDetailEmail' : 'passwortLinkDetailLink', {
                    email: String(e.details.email ?? ''),
                  })}
                </p>
              )}
              <p className="text-xs text-muted-foreground">
                {formatDateTime(`${e.zeit.replace(' ', 'T')}Z`)}
                {` · ${e.user_email ?? t('system')}`}
              </p>
            </ListTile>
          ))}
        </div>
      )}
    </>
  )
}

export default function BetriebProtokollPage() {
  return (
    <BetriebShell>
      <ProtokollInhalt />
    </BetriebShell>
  )
}
