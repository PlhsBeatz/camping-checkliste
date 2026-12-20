/**
 * Übersetzungen außerhalb von React (#414): Push, Attention-Feed, iCal, zod-Meldungen.
 * Texte kommen in der Sprache des Empfängers über `createTranslator` aus next-intl:
 *
 *   const t = createTranslator({ locale, messages: nachrichten(locale), namespace: 'push' })
 *
 * Client- und servertauglich (kein Next-Request nötig).
 */

import de from '../../../messages/de.json'
import { DEFAULT_LOCALE, isLocale, type Locale } from '@/i18n/config'

export type Nachrichten = typeof de

const MESSAGES: Record<Locale, Nachrichten> = { de }

/** Alle Texte einer Sprache (unbekannte Sprache → Standard) */
export function nachrichten(locale: Locale = DEFAULT_LOCALE): Nachrichten {
  return MESSAGES[isLocale(locale) ? locale : DEFAULT_LOCALE]
}
