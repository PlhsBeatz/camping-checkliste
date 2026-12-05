/**
 * Zentrale zod-Fehlermeldungen (#350): Standardtexte aus `messages/<sprache>.json`
 * (Namensraum `validation`), unbekannte Fälle über die mitgelieferte zod-Übersetzung.
 *
 * Eigene Meldungen in Schemas (`.min(1, 'Pflichtfeld')`) haben weiter Vorrang – die Map greift
 * nur, wo ein Schema keinen Text vorgibt (zod: `localeError`, niedrigste Priorität).
 * Installiert auf dem Server in `api-handler.ts`, im Browser über `I18nSetup`.
 */

import { z } from 'zod'
import { createTranslator } from 'next-intl'
import de from '../../../messages/de.json'
import { DEFAULT_LOCALE, type Locale } from '@/i18n/config'

type ZodIssue = Parameters<NonNullable<z.core.$ZodConfig['localeError']>>[0]

const MESSAGES: Record<Locale, typeof de> = { de }
const ZOD_FALLBACK: Record<Locale, () => { localeError: z.core.$ZodErrorMap }> = { de: z.locales.de }

const SIZE_KEYS = {
  string: ['tooSmallString', 'tooBigString'],
  array: ['tooSmallArray', 'tooBigArray'],
  set: ['tooSmallArray', 'tooBigArray'],
  number: ['tooSmallNumber', 'tooBigNumber'],
  int: ['tooSmallNumber', 'tooBigNumber'],
  bigint: ['tooSmallNumber', 'tooBigNumber'],
} as const

/** Fehler-Map für eine Sprache (ohne Seiteneffekt – für Tests und `installZodErrorMap`) */
export function createZodErrorMap(locale: Locale = DEFAULT_LOCALE): z.core.$ZodErrorMap {
  const t = createTranslator({ locale, messages: MESSAGES[locale], namespace: 'validation' })
  const fallback = ZOD_FALLBACK[locale]().localeError

  return (issue: ZodIssue) => {
    switch (issue.code) {
      case 'invalid_type':
        if (issue.input === undefined || issue.input === null) return t('required')
        return issue.expected === 'int' ? t('notInteger') : t('invalidType')
      case 'too_small': {
        const keys = SIZE_KEYS[issue.origin as keyof typeof SIZE_KEYS]
        if (!keys) break
        // Leerer Pflicht-Text („min(1)“) liest sich als „Pflichtfeld“
        if (issue.origin === 'string' && Number(issue.minimum) === 1) return t('required')
        return t(keys[0], { minimum: Number(issue.minimum) })
      }
      case 'too_big': {
        const keys = SIZE_KEYS[issue.origin as keyof typeof SIZE_KEYS]
        if (!keys) break
        return t(keys[1], { maximum: Number(issue.maximum) })
      }
      case 'invalid_format':
        if (issue.format === 'email') return t('invalidEmail')
        if (issue.format === 'url') return t('invalidUrl')
        return t('invalidFormat')
      case 'invalid_value':
        return t('invalidOption')
      case 'unrecognized_keys':
        return t('unknownKeys', { keys: issue.keys.join(', ') })
      case 'invalid_union':
        return t('invalid')
    }
    return fallback(issue)
  }
}

let installiert = false

/** Map einmalig global setzen (idempotent) */
export function installZodErrorMap(locale: Locale = DEFAULT_LOCALE): void {
  if (installiert) return
  z.config({ localeError: createZodErrorMap(locale) })
  installiert = true
}
