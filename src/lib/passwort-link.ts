/**
 * „Passwort vergessen“ (#535): Link erzeugen und verschicken.
 * Weder Link noch Adresse dürfen in Logs landen – geloggt wird nur die Benutzer-ID.
 */
import type { D1Database } from '@cloudflare/workers-types'
import { createTranslator } from 'next-intl'
import { kontoFuerPasswortLink, neuesPasswortToken, passwortTokenAnweisung } from '@/lib/db/passwort-link'
import { nutzerSprache } from '@/lib/db/sprache'
import { nachrichten } from '@/lib/i18n/messages'
import { logger } from '@/lib/logger'
import { konfigurierteAppUrl } from '@/lib/mail/app-url'
import { getMailTransport, type MailUmgebung } from '@/lib/mail/mail-transport'

/**
 * Pfad der Seite mit dem Token im Fragment: Das schickt der Browser nicht an den Server, es steht
 * also weder in den Request-Logs von Cloudflare noch im Referer.
 */
export function passwortLinkPfad(token: string): string {
  return `/passwort-zuruecksetzen#${token}`
}

/** Link per E-Mail schicken; `false`, wenn der Versand aus ist oder scheitert */
export async function sendePasswortLink(
  db: D1Database,
  env: MailUmgebung,
  konto: { id: string; email: string },
  token: string
): Promise<boolean> {
  const appUrl = konfigurierteAppUrl(env)
  const mail = getMailTransport(env)
  if (!appUrl || !mail.aktiv) return false
  const locale = await nutzerSprache(db, konto.id)
  const t = createTranslator({ locale, messages: nachrichten(locale), namespace: 'mail.passwortLink' })
  const ergebnis = await mail.send({
    to: konto.email,
    subject: t('betreff'),
    // Nur Text: Bei HTML schreiben Versanddienste Links zur Klickmessung um
    text: t('text', { link: `${appUrl}${passwortLinkPfad(token)}` }),
  })
  if (!ergebnis.sent) {
    logger.error('E-Mail zum Zurücksetzen des Passworts nicht verschickt', ergebnis.error, { userId: konto.id })
  }
  return ergebnis.sent
}

/** Selbst angefordert: unbekannte Adresse → es passiert nichts (die Antwort verrät das nicht) */
export async function bearbeitePasswortAnforderung(db: D1Database, env: MailUmgebung, email: string): Promise<void> {
  const konto = await kontoFuerPasswortLink(db, email)
  if (!konto) return
  const token = neuesPasswortToken()
  await (await passwortTokenAnweisung(db, konto.id, token)).run()
  await sendePasswortLink(db, env, konto, token)
}
