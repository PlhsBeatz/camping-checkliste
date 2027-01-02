'use client'

import { useEffect, useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { Download, FileText, ImageOff, Info } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { ResponsiveModal } from '@/components/ui/responsive-modal'
import { ZeilenSkeleton } from '@/components/list-skeleton'
import { MailHtmlRahmen } from '@/components/mail-html-rahmen'
import {
  type BookingImportPending,
  type UrlaubCampingplatzEmail,
} from '@/lib/booking-types'
import { formatDateTime } from '@/lib/i18n/format'
import { baueMailDokument, leseMail, type GeleseneMail, type MailAnhang } from '@/lib/mail-ansicht'
import { queryKeys } from '@/lib/query-keys'

/** „2. Jan. 2027, 10:00“; unlesbare Werte unverändert */
export function formatMailDatum(iso: string): string {
  if (Number.isNaN(new Date(iso).getTime())) return iso
  return formatDateTime(iso, { dateStyle: 'medium', timeStyle: 'short' })
}

/** Mail am Aufenthalt oder noch nicht zugeordneter Import – je eigene Route mit eigenen Rechten */
export type LesbareMail = UrlaubCampingplatzEmail | BookingImportPending

function originalUrl(mail: LesbareMail): string {
  return 'stay_id' in mail
    ? `/api/vacations/stays/${encodeURIComponent(mail.stay_id)}/emails/${encodeURIComponent(mail.id)}/original`
    : `/api/booking-import/${encodeURIComponent(mail.id)}/original`
}

async function ladeOriginal(email: LesbareMail): Promise<GeleseneMail> {
  const res = await fetch(originalUrl(email))
  if (!res.ok) throw new Error(`Original: HTTP ${res.status}`)
  return leseMail(await res.arrayBuffer())
}

/** Buchungsmail in der App lesen (#201): Original aus dem Speicher, sonst der gespeicherte Text. */
export function BuchungsmailAnsicht({
  email,
  open,
  onOpenChange,
}: {
  email: LesbareMail
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const t = useTranslations('buchung.emails')
  const tTyp = useTranslations('buchung.emailTyp')
  return (
    <ResponsiveModal
      open={open}
      onOpenChange={onOpenChange}
      title={email.betreff || ('email_typ' in email ? tTyp(email.email_typ) : t('ohneBetreff'))}
      description={
        <span className="block break-words">
          {email.absender && <span className="block">{t('von', { absender: email.absender })}</span>}
          {email.empfangen_am && <span className="block">{formatMailDatum(email.empfangen_am)}</span>}
        </span>
      }
      contentClassName="sm:max-h-[90dvh] sm:max-w-3xl sm:overflow-y-auto"
    >
      <MailInhalt email={email} />
    </ResponsiveModal>
  )
}

function MailInhalt({ email }: { email: LesbareMail }) {
  const t = useTranslations('buchung.emails')
  const hatOriginal = 'hat_original' in email ? email.hat_original : Boolean(email.r2_object_key)
  const { data: mail, isLoading, isError, isFetching, refetch } = useQuery({
    queryKey: queryKeys.vacations.mailOriginal(email.id),
    queryFn: () => ladeOriginal(email),
    enabled: hatOriginal,
    // Das Original ändert sich nie; große Anhänge aber nicht lange im Speicher halten
    staleTime: Infinity,
    gcTime: 60_000,
  })

  if (isLoading) return <ZeilenSkeleton rows={4} label={t('laedt')} />
  if (mail) return <Original mail={mail} />
  return (
    <div className="min-w-0 space-y-3">
      <div className="flex items-start gap-2 rounded-lg bg-muted px-3 py-2 text-sm text-muted-foreground">
        <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
        <div className="space-y-2">
          <p>{hatOriginal ? t('originalNichtGeladen') : t('originalFehlt')}</p>
          {isError && (
            <Button variant="outline" size="sm" disabled={isFetching} onClick={() => void refetch()}>
              {t('erneutLaden')}
            </Button>
          )}
        </div>
      </div>
      <MailText text={email.inhalt_text} />
    </div>
  )
}

function MailText({ text }: { text: string | null }) {
  const t = useTranslations('buchung.emails')
  if (!text) return <p className="text-sm text-muted-foreground">{t('keinInhalt')}</p>
  return <p className="whitespace-pre-wrap break-words text-sm text-foreground">{text}</p>
}

function Original({ mail }: { mail: GeleseneMail }) {
  const t = useTranslations('buchung.emails')
  const [externeBilder, setExterneBilder] = useState(false)
  const ansicht = useMemo(
    () => (mail.html ? baueMailDokument(mail, { externeBilder }) : null),
    [mail, externeBilder]
  )
  return (
    <div className="min-w-0 space-y-4">
      {mail.anhaenge.length > 0 && <Anhaenge anhaenge={mail.anhaenge} />}
      {ansicht?.hatExterneBilder && !externeBilder && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-muted px-3 py-2 text-sm text-muted-foreground">
          <span className="flex items-center gap-2">
            <ImageOff className="h-4 w-4 shrink-0" aria-hidden />
            {t('bilderBlockiert')}
          </span>
          <Button variant="outline" size="sm" onClick={() => setExterneBilder(true)}>
            {t('bilderLaden')}
          </Button>
        </div>
      )}
      {ansicht ? <MailHtmlRahmen dokument={ansicht.dokument} title={t('inhalt')} /> : <MailText text={mail.text} />}
    </div>
  )
}

function Anhaenge({ anhaenge }: { anhaenge: MailAnhang[] }) {
  const t = useTranslations('buchung.emails')
  const [urls, setUrls] = useState<string[]>([])
  useEffect(() => {
    const neu = anhaenge.map((a) => URL.createObjectURL(new Blob([a.daten], { type: a.typ })))
    setUrls(neu)
    return () => neu.forEach((url) => URL.revokeObjectURL(url))
  }, [anhaenge])

  return (
    <ul aria-label={t('anhaenge')} className="space-y-2">
      {anhaenge.map((anhang, i) => {
        const name = anhang.name || t('anhangOhneName', { nummer: i + 1 })
        const url = urls[i]
        return (
          <li key={i} className="flex items-center gap-2 rounded-lg border border-subtle px-3 py-2 text-sm">
            <FileText className="h-4 w-4 shrink-0 text-brand-heading" aria-hidden />
            {anhang.anzeigbar && url ? (
              <a
                href={url}
                target="_blank"
                rel="noopener noreferrer"
                className="min-w-0 flex-1 truncate font-medium text-brand-heading hover:underline"
              >
                {name}
              </a>
            ) : (
              <span className="min-w-0 flex-1 truncate">{name}</span>
            )}
            {url && (
              <Button variant="ghost" size="icon" className="h-9 w-9 shrink-0" asChild>
                <a href={url} download={name} aria-label={t('herunterladen', { name })}>
                  <Download className="h-4 w-4" aria-hidden />
                </a>
              </Button>
            )}
          </li>
        )
      })}
    </ul>
  )
}
