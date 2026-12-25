'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { ChevronRight, Mail } from 'lucide-react'
import { BuchungsmailAnsicht, formatMailDatum } from '@/components/buchungsmail-ansicht'
import type { UrlaubCampingplatzEmail } from '@/lib/booking-types'
import { EMAIL_TYP_LABELS } from '@/lib/booking-types'

/** Mit einem Aufenthalt verknüpfte Buchungs-E-Mails; ein Tipp öffnet die Mail in der App (#201). */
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
        <li key={em.id}>
          <EmailKachel email={em} />
        </li>
      ))}
    </ul>
  )
}

function EmailKachel({ email }: { email: UrlaubCampingplatzEmail }) {
  const [offen, setOffen] = useState(false)
  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        onClick={() => setOffen(true)}
        className="flex w-full items-center gap-2 rounded-xl border border-subtle bg-card p-3 text-left text-sm shadow-sm hover:bg-muted"
      >
        <span className="min-w-0 flex-1 space-y-1.5">
          <span className="flex items-start justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-brand-heading">
              <Mail className="h-4 w-4 shrink-0" aria-hidden />
              {EMAIL_TYP_LABELS[email.email_typ]}
            </span>
            <span className="whitespace-nowrap text-xs text-muted-foreground">
              {email.empfangen_am ? formatMailDatum(email.empfangen_am) : '—'}
            </span>
          </span>
          {email.betreff && <span className="block font-medium leading-snug text-foreground">{email.betreff}</span>}
          {email.absender && <span className="block truncate text-xs text-muted-foreground">{email.absender}</span>}
          {email.inhalt_text && (
            <span className="line-clamp-3 whitespace-pre-wrap text-xs text-muted-foreground">{email.inhalt_text}</span>
          )}
        </span>
        <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
      </button>
      <BuchungsmailAnsicht email={email} open={offen} onOpenChange={setOffen} />
    </>
  )
}
