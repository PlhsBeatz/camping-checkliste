import type { MailUmgebung } from './mail-transport'
import { getMailTransport } from './mail-transport'

/**
 * Öffentliche Adresse der App aus der Konfiguration (`NEXT_PUBLIC_APP_URL`), ohne Schrägstrich am Ende.
 * Für Links in E-Mails nie aus dem `Host`-Header bauen: Der kommt vom Aufrufer, ein gefälschter Wert
 * würde den Link samt Token auf eine fremde Seite lenken (#535).
 */
export function konfigurierteAppUrl(env: MailUmgebung | undefined): string | null {
  const wert = env?.NEXT_PUBLIC_APP_URL?.trim()
  if (!wert) return null
  try {
    const url = new URL(wert)
    const lokal = url.hostname === 'localhost' || url.hostname === '127.0.0.1'
    return url.protocol === 'https:' || (lokal && url.protocol === 'http:') ? url.origin : null
  } catch {
    return null
  }
}

/** Kann die App Mails mit Links verschicken? Braucht einen aktiven Versandweg und die eigene Adresse. */
export function mailMitLinkMoeglich(env: MailUmgebung | undefined): boolean {
  return getMailTransport(env).aktiv && konfigurierteAppUrl(env) !== null
}
