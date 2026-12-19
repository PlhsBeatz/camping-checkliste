'use client'

import { useTranslations } from 'next-intl'
import { ExternalLink, Mail } from 'lucide-react'
import { GmailOpenLink } from '@/components/gmail-open-link'
import type { UrlaubCampingplatzEmail } from '@/lib/booking-types'
import { EMAIL_TYP_LABELS } from '@/lib/booking-types'
import { format } from 'date-fns'
import { dateFnsLocale } from '@/lib/i18n/format'

function formatEmailDate(iso: string | null): string {
  if (!iso) return '—'
  try {
    return format(new Date(iso), 'd. MMM yyyy, HH:mm', { locale: dateFnsLocale() })
  } catch {
    return iso
  }
}

/** Mit einem Aufenthalt verknüpfte Buchungs-E-Mails (Typ, Datum, Betreff, Vorschau, Gmail-Link). */
export function StayEmailList({ emails }: { emails: UrlaubCampingplatzEmail[] }) {
  const t = useTranslations('buchung.emails')
  if (emails.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        {t('keine')}
      </p>
    )
  }
  return (
    <ul className="space-y-3">
      {emails.map((em) => (
        <li
          key={em.id}
          className="rounded-xl border border-subtle bg-card p-3 space-y-1.5 text-sm shadow-sm"
        >
          <div className="flex items-start justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-brand-heading">
              <Mail className="h-4 w-4 shrink-0" aria-hidden />
              {EMAIL_TYP_LABELS[em.email_typ]}
            </span>
            <span className="text-xs text-muted-foreground whitespace-nowrap">
              {formatEmailDate(em.empfangen_am)}
            </span>
          </div>
          {em.betreff && <p className="font-medium text-foreground leading-snug">{em.betreff}</p>}
          {em.absender && <p className="text-xs text-muted-foreground truncate">{em.absender}</p>}
          {em.inhalt_text && (
            <p className="text-xs text-muted-foreground line-clamp-3 whitespace-pre-wrap">
              {em.inhalt_text}
            </p>
          )}
          {em.gmail_suchlink && (
            <GmailOpenLink
              webHref={em.gmail_suchlink}
              className="inline-flex items-center gap-1 text-xs font-medium text-brand-heading hover:underline"
            >
              {t('inGmailOeffnen')}
              <ExternalLink className="h-3.5 w-3.5" aria-hidden />
            </GmailOpenLink>
          )}
        </li>
      ))}
    </ul>
  )
}
