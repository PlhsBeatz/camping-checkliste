/**
 * next-intl ohne Sprachpräfix (#350): Sprache und Texte je Anfrage.
 *
 * Solange nur eine Sprache existiert, werden weder Cookies noch Header gelesen – sonst würde
 * jede Seite dynamisch gerendert (mehr Worker-Last, kein statischer HTML-Cache).
 * Mit der zweiten Sprache (2.1) greift die Auflösung aus `resolveLocale`; die Sprache des
 * Nutzers kommt dann aus dem Profil dazu.
 */

import { getRequestConfig } from 'next-intl/server'
import { DEFAULT_LOCALE, DEFAULT_TIME_ZONE, LOCALE_COOKIE, LOCALES, resolveLocale, type Locale } from './config'

const MESSAGES: Record<Locale, () => Promise<{ default: IntlMessages }>> = {
  de: () => import('../../messages/de.json'),
}

type IntlMessages = typeof import('../../messages/de.json')

async function requestLocale(): Promise<Locale> {
  if ((LOCALES as readonly string[]).length === 1) return DEFAULT_LOCALE
  const { cookies, headers } = await import('next/headers')
  const [cookieStore, headerStore] = await Promise.all([cookies(), headers()])
  return resolveLocale({
    cookieLocale: cookieStore.get(LOCALE_COOKIE)?.value,
    acceptLanguage: headerStore.get('accept-language'),
  })
}

export default getRequestConfig(async () => {
  const locale = await requestLocale()
  return {
    locale,
    timeZone: DEFAULT_TIME_ZONE,
    messages: (await MESSAGES[locale]()).default,
  }
})
