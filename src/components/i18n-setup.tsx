'use client'

import { installZodErrorMap } from '@/lib/i18n/zod-errors'

// Beim Laden des Moduls – vor dem ersten Formular-Parse (#350)
installZodErrorMap()

/** Installiert die zentrale zod-Fehler-Map im Browser; rendert nichts */
export function I18nSetup() {
  return null
}
