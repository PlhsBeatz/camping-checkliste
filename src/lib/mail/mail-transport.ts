/**
 * Mail-Schnittstelle (#353), genutzt für „Passwort vergessen“ (#535).
 *
 * Auswahl über die Umgebungsvariable `MAIL_TRANSPORT`:
 * - `none` (Standard): verschickt nichts – `send` liefert `{ sent: false, reason: 'disabled' }`,
 *   aufrufender Code bleibt beim Verhalten ohne Versand (Link zum Teilen anzeigen).
 * - `http`: HTTP-API eines Versanddienstes, Variablen `MAIL_HTTP_PROVIDER` (Standard und bisher
 *   einziger Wert: `brevo`), `MAIL_HTTP_API_KEY`, `MAIL_FROM`
 *
 * Geplante Adapter (noch nicht umgesetzt, siehe docs/installation.md „E-Mail-Versand“):
 * - `smtp`: beliebiger Anbieter über TCP-Sockets (`cloudflare:sockets`, STARTTLS),
 *   Variablen `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `MAIL_FROM`
 * - `cloudflare`: Cloudflare Email Service / `send_email`-Binding, Variable `MAIL_FROM`
 *   (freie Empfänger nur im bezahlten Workers-Tarif)
 *
 * Unbekannte Werte und unvollständige Einstellungen fallen mit Warnung auf `none` zurück, damit ein Tippfehler keine Funktion bricht.
 */

import { logger } from '@/lib/logger'
import { brevoMailTransport, parseMailFrom } from './http-transport'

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

/** Variablen, aus denen sich der Versandweg ergibt */
export interface MailUmgebung {
  MAIL_TRANSPORT?: string
  MAIL_HTTP_PROVIDER?: string
  MAIL_HTTP_API_KEY?: string
  MAIL_FROM?: string
  /** Öffentliche Adresse der App – Links in Mails, siehe `app-url.ts` */
  NEXT_PUBLIC_APP_URL?: string
}

export interface MailTransport {
  /** Name des Adapters, z. B. für Diagnose/Anzeige */
  readonly name: MailTransportName
  /** `true`, wenn tatsächlich verschickt werden kann */
  readonly aktiv: boolean
  send(nachricht: MailNachricht): Promise<MailSendErgebnis>
}

export const MAIL_TRANSPORT_NAMES = ['none', 'http'] as const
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

function httpMailTransport(env: MailUmgebung): MailTransport {
  const provider = env.MAIL_HTTP_PROVIDER?.trim().toLowerCase() || 'brevo'
  const apiKey = env.MAIL_HTTP_API_KEY?.trim()
  const absender = parseMailFrom(env.MAIL_FROM)
  if (provider !== 'brevo' || !apiKey || !absender) {
    logger.warn('MAIL_TRANSPORT=http unvollständig eingerichtet – E-Mail-Versand bleibt aus', undefined, {
      provider,
      schluesselGesetzt: !!apiKey,
      absenderGueltig: !!absender,
    })
    return noneMailTransport
  }
  return brevoMailTransport({ apiKey, absender })
}

/** Transport aus der Umgebung (`MAIL_TRANSPORT`) */
export function getMailTransport(env: MailUmgebung | undefined): MailTransport {
  switch (resolveMailTransportName(env?.MAIL_TRANSPORT)) {
    case 'http':
      return httpMailTransport(env ?? {})
    case 'none':
    default:
      return noneMailTransport
  }
}
