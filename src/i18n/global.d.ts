import type messages from '../../messages/de.json'
import type { Locale } from './config'

// Typsichere Schlüssel für useTranslations/getTranslations (#350): Deutsch ist die Referenz
declare module 'next-intl' {
  interface AppConfig {
    Locale: Locale
    Messages: typeof messages
  }
}
