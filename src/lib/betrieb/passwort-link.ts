import type { D1Database } from '@cloudflare/workers-types'
import { neuesPasswortToken, passwortTokenAnweisung } from '@/lib/db/passwort-link'
import { mailMitLinkMoeglich } from '@/lib/mail/app-url'
import type { MailUmgebung } from '@/lib/mail/mail-transport'
import { passwortLinkPfad, sendePasswortLink } from '@/lib/passwort-link'
import { protokollAnweisung, type Betreiber } from './protokoll'

/**
 * Betreiber löst für ein Mitglied einen Link zum Zurücksetzen aus (#535): per E-Mail oder, wenn das nicht
 * geht, als Pfad zum Weitergeben. `null`, wenn das Konto nicht zum Team gehört. Das Protokoll nennt
 * Konto und Weg, nie den Link.
 */
export async function erstellePasswortLink(
  db: D1Database,
  env: MailUmgebung,
  betreiber: Betreiber,
  mandantId: string,
  userId: string
): Promise<{ perEmail: true } | { perEmail: false; pfad: string } | null> {
  const konto = await db
    .prepare(
      `SELECT u.id, u.email FROM mandant_mitglieder mm JOIN users u ON u.id = mm.user_id
       WHERE mm.mandant_id = ? AND mm.user_id = ? AND u.geloescht_am IS NULL`
    )
    .bind(mandantId, userId)
    .first<{ id: string; email: string }>()
  if (!konto) return null

  const token = neuesPasswortToken()
  const eintrag = (weg: 'email' | 'link') =>
    protokollAnweisung(db, betreiber, 'passwort_link_erstellt', mandantId, { user_id: konto.id, email: konto.email, weg })
  const perEmail = mailMitLinkMoeglich(env)
  // Protokoll zusammen mit dem Token: kein gültiger Link ohne Eintrag
  await db.batch([await passwortTokenAnweisung(db, konto.id, token), eintrag(perEmail ? 'email' : 'link')])
  if (perEmail) {
    if (await sendePasswortLink(db, env, konto, token)) return { perEmail: true }
    await eintrag('link').run()
  }
  return { perEmail: false, pfad: passwortLinkPfad(token) }
}
