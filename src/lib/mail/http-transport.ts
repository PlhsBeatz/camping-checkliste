/**
 * Adapter `http` (#535): Versand über die HTTP-API eines Versanddienstes, derzeit Brevo
 * (kostenlos bis 300 Mails am Tag; Einrichtung in docs/betrieb.md).
 *
 * Fehler nennen nur Status und Code des Dienstes – nie Empfänger, Text oder Schlüssel, weil die
 * Nachricht einen Link zum Zurücksetzen enthalten kann.
 */
import type { MailNachricht, MailSendErgebnis, MailTransport } from './mail-transport'

const BREVO_URL = 'https://api.brevo.com/v3/smtp/email'
const TIMEOUT_MS = 10_000

export interface MailAbsender {
  email: string
  name?: string
}

/** `MAIL_FROM`: `adresse@example.de` oder `CampCheck <adresse@example.de>`; `null`, wenn ungültig */
export function parseMailFrom(value: string | null | undefined): MailAbsender | null {
  const v = (value ?? '').trim()
  const mitName = /^(.*)<([^<>]+)>$/.exec(v)
  const email = (mitName ? mitName[2]! : v).trim()
  if (!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email)) return null
  const name = mitName?.[1]?.trim().replace(/^"(.*)"$/, '$1')
  return name ? { email, name } : { email }
}

export function brevoMailTransport(opts: { apiKey: string; absender: MailAbsender }): MailTransport {
  return {
    name: 'http',
    aktiv: true,
    async send(nachricht: MailNachricht): Promise<MailSendErgebnis> {
      const an = Array.isArray(nachricht.to) ? nachricht.to : [nachricht.to]
      try {
        const res = await fetch(BREVO_URL, {
          method: 'POST',
          headers: { 'api-key': opts.apiKey, 'content-type': 'application/json', accept: 'application/json' },
          body: JSON.stringify({
            sender: opts.absender,
            to: an.map((email) => ({ email })),
            subject: nachricht.subject,
            textContent: nachricht.text,
            ...(nachricht.html ? { htmlContent: nachricht.html } : {}),
            ...(nachricht.replyTo ? { replyTo: { email: nachricht.replyTo } } : {}),
          }),
          signal: AbortSignal.timeout(TIMEOUT_MS),
        })
        const json = (await res.json().catch(() => null)) as { messageId?: unknown; code?: unknown } | null
        if (!res.ok) {
          const code = typeof json?.code === 'string' ? ` (${json.code})` : ''
          return { sent: false, reason: 'error', error: `Versanddienst antwortet mit ${res.status}${code}` }
        }
        return typeof json?.messageId === 'string' ? { sent: true, id: json.messageId } : { sent: true }
      } catch (error) {
        const art = error instanceof Error ? error.name : 'unbekannt'
        return { sent: false, reason: 'error', error: `Versanddienst nicht erreichbar (${art})` }
      }
    },
  }
}
