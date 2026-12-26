'use client'

import { useQuery } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { CheckCircle2, XCircle } from 'lucide-react'
import { BetriebShell } from '@/components/betrieb/betrieb-shell'
import { PageHeader } from '@/components/page-header'
import { CardGridSkeleton } from '@/components/list-skeleton'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { fetchApiData } from '@/lib/api-query'
import type { PlattformStatus } from '@/lib/betrieb/plattform'
import { queryKeys } from '@/lib/query-keys'

function Zustand({ ok, text }: { ok: boolean; text: string }) {
  const Icon = ok ? CheckCircle2 : XCircle
  return (
    <span className={ok ? 'inline-flex items-center gap-1 text-primary' : 'inline-flex items-center gap-1 text-muted-foreground'}>
      <Icon className="h-4 w-4" aria-hidden />
      {text}
    </span>
  )
}

function PlattformInhalt() {
  const t = useTranslations('betrieb')
  const { data, isPending, isError } = useQuery({
    queryKey: queryKeys.betrieb.plattform,
    queryFn: () => fetchApiData<PlattformStatus>('/api/betrieb/plattform'),
  })

  return (
    <>
      <PageHeader title={t('navPlattform')} subtitle={t('plattformSubtitle')} />
      <p className="max-w-2xl text-sm text-muted-foreground">{t('plattformHint')}</p>
      {isPending ? (
        <CardGridSkeleton label={t('navPlattform')} />
      ) : isError ? (
        <p className="text-sm text-destructive">{t('loadFailed')}</p>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">{t('plattformSchluesselTitel')}</CardTitle>
            </CardHeader>
            <CardContent>
              <ul className="space-y-2 text-sm">
                {data.schluessel.map((s) => (
                  <li key={s.name} className="flex flex-wrap items-center justify-between gap-2">
                    <span>
                      {t(`plattformSchluessel.${s.name}`)}
                      <code className="ml-2 text-xs text-muted-foreground">{s.name}</code>
                    </span>
                    <Zustand ok={s.gesetzt} text={s.gesetzt ? t('eingerichtet') : t('fehlt')} />
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
          <div className="space-y-4">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">{t('plattformMailTitel')}</CardTitle>
              </CardHeader>
              <CardContent className="text-sm">
                <Zustand
                  ok={data.mail.aktiv && data.mail.appUrl}
                  text={
                    !data.mail.aktiv
                      ? t('mailAus')
                      : data.mail.appUrl
                        ? t('mailAktiv', { transport: data.mail.transport })
                        : t('mailOhneAdresse')
                  }
                />
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle className="text-base">{t('plattformBuchungTitel')}</CardTitle>
              </CardHeader>
              <CardContent className="text-sm">
                <Zustand
                  ok={!!data.buchungsmailAdresse}
                  text={
                    data.buchungsmailAdresse ? t('buchungAdresse', { adresse: data.buchungsmailAdresse }) : t('buchungKeine')
                  }
                />
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle className="text-base">{t('plattformDateienTitel')}</CardTitle>
              </CardHeader>
              <CardContent className="text-sm text-muted-foreground">
                {data.r2AltschluesselErlaubt ? t('altschluesselErlaubt') : t('altschluesselGesperrt')}
              </CardContent>
            </Card>
          </div>
        </div>
      )}
    </>
  )
}

export default function BetriebPlattformPage() {
  return (
    <BetriebShell>
      <PlattformInhalt />
    </BetriebShell>
  )
}
