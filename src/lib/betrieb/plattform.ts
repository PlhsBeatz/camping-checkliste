/**
 * Plattformweite Einstellungen (#410): Fremd-API-Schlüssel und Mailversand sind Secrets/Variablen des
 * Workers und gelten für alle Teams. Der Inhaber-Bereich zeigt sie nicht; der Betriebsbereich nennt
 * nur, **ob** etwas eingerichtet ist – nie Werte.
 */
import { konfigurierteAppUrl } from '@/lib/mail/app-url'
import { getMailTransport, type MailUmgebung } from '@/lib/mail/mail-transport'
import { R2_ALTSCHLUESSEL_ERLAUBT } from '@/lib/r2-team'

/** Schlüssel, die Module mit Fremd-API brauchen (Name der Variable → Zweck in messages `betrieb.plattformSchluessel.*`) */
export const PLATTFORM_SCHLUESSEL = [
  'INTEGRATION_CRON_SECRET',
  'OPENROUTER_API_KEY',
  'GOOGLE_MAPS_API_KEY',
  'NEXT_PUBLIC_GOOGLE_MAPS_API_KEY',
  'VAPID_PRIVATE_KEY',
  'GITHUB_TOKEN',
] as const
// GOOGLE_DISTANCE_MATRIX_API_KEY fehlt bewusst: nur Ersatz für GOOGLE_MAPS_API_KEY bei Routen

export type PlattformSchluessel = (typeof PLATTFORM_SCHLUESSEL)[number]

export interface PlattformStatus {
  schluessel: Array<{ name: PlattformSchluessel; gesetzt: boolean }>
  /** `appUrl`: `NEXT_PUBLIC_APP_URL` gültig gesetzt – ohne sie gehen keine Mails mit Links hinaus (#535) */
  mail: { transport: string; aktiv: boolean; appUrl: boolean }
  buchungsmailAdresse: string | null
  r2AltschluesselErlaubt: boolean
}

export function plattformStatus(env: Record<string, unknown>): PlattformStatus {
  const gesetzt = (name: string) => typeof env[name] === 'string' && (env[name] as string).trim() !== ''
  const mail = getMailTransport(env as MailUmgebung)
  return {
    schluessel: PLATTFORM_SCHLUESSEL.map((name) => ({ name, gesetzt: gesetzt(name) })),
    mail: { transport: mail.name, aktiv: mail.aktiv, appUrl: konfigurierteAppUrl(env as MailUmgebung) !== null },
    buchungsmailAdresse: gesetzt('BUCHUNGSMAIL_ADRESSE') ? String(env.BUCHUNGSMAIL_ADRESSE).trim() : null,
    r2AltschluesselErlaubt: R2_ALTSCHLUESSEL_ERLAUBT,
  }
}
