/**
 * Antwortsprache der KI (#414): Die Prompts bleiben deutsch, nur die Freitexte der Antwort
 * (Begründungen, Hinweise) kommen in der Sprache des Empfängers.
 */
import { DEFAULT_LOCALE, type Locale } from '@/i18n/config'

/** Name der Sprache auf Deutsch („de“ → „Deutsch“) – passend zu den deutschen Prompts */
export function sprachname(locale: Locale = DEFAULT_LOCALE): string {
  try {
    return new Intl.DisplayNames('de', { type: 'language' }).of(locale) ?? locale
  } catch {
    return locale
  }
}

/** System-Prompt um die Antwortsprache ergänzen */
export function mitAntwortsprache(system: string, locale: Locale = DEFAULT_LOCALE): string {
  return `${system}\nSchreibe alle Freitexte der Antwort (Begründungen, Hinweise) auf ${sprachname(locale)}; JSON-Schlüssel und IDs bleiben unverändert.`
}
