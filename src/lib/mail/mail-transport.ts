/**
 * Mail-Schnittstelle (#353). Die App verschickt bisher keine E-Mails; diese Schnittstelle legt
 * fest, wie das künftig angebunden wird (Einladungen, „Passwort vergessen“, Benachrichtigungen).
 *
 * Auswahl über die Umgebungsvariable `MAIL_TRANSPORT`:
 * - `none` (Standard): verschickt nichts – `send` liefert `{ sent: false, reason: 'disabled' }`,
 *   aufrufender Code bleibt beim heutigen Verhalten (Link zum Teilen anzeigen).
 *
 * Geplante Adapter (noch nicht umgesetzt, siehe README „Umgebungsvariablen“):
 * - `smtp`: beliebiger Anbieter über TCP-Sockets (`cloudflare:sockets`, STARTTLS),
 *   Variablen `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `MAIL_FROM`
 * - `http`: HTTP-API eines Versanddienstes (z. B. Brevo, Postmark, Resend),
 *   Variablen `MAIL_HTTP_PROVIDER`, `MAIL_HTTP_API_KEY`, `MAIL_FROM`
 * - `cloudflare`: Cloudflare Email Service / `send_email`-Binding, Variable `MAIL_FROM`
 *
 * Unbekannte Werte fallen mit Warnung auf `none` zurück, damit ein Tippfehler keine Funktion bricht.
 */

import { logger } from '@/lib/logger'

export interface MailNachricht {
  to: string | string[]
  subject: string
  text: string
  html?: string
  replyTo?: string
}

export type MailSendErgebnis =
  | { sent: true; id?: string }
  | { sent: false; reason: 'disabled' | 'error'; error?: string }

export interface MailTransport {
  /** Name des Adapters, z. B. für Diagnose/Anzeige */
  readonly name: MailTransportName
  /** `true`, wenn tatsächlich verschickt werden kann */
  readonly aktiv: boolean
  send(nachricht: MailNachricht): Promise<MailSendErgebnis>
}

export const MAIL_TRANSPORT_NAMES = ['none'] as const
export type MailTransportName = (typeof MAIL_TRANSPORT_NAMES)[number]

/** Adapter `none`: verschickt nichts (Verhalten wie vor #353) */
export const noneMailTransport: MailTransport = {
  name: 'none',
  aktiv: false,
  async send() {
    return { sent: false, reason: 'disabled' }
  },
}

export function resolveMailTransportName(value: string | null | undefined): MailTransportName {
  const v = (value ?? '').trim().toLowerCase()
  if (!v) return 'none'
  if ((MAIL_TRANSPORT_NAMES as readonly string[]).includes(v)) return v as MailTransportName
  logger.warn('Unbekannter MAIL_TRANSPORT – E-Mail-Versand bleibt aus', undefined, { mailTransport: v })
  return 'none'
}

/** Transport aus der Umgebung (`MAIL_TRANSPORT`) */
export function getMailTransport(env: { MAIL_TRANSPORT?: string } | undefined): MailTransport {
  switch (resolveMailTransportName(env?.MAIL_TRANSPORT)) {
    case 'none':
    default:
      return noneMailTransport
  }
}
