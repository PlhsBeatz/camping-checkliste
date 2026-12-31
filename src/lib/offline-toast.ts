/**
 * Einheitliche Offline-Hinweise. Den Zustand „offline“ und die Zahl offener Änderungen zeigt schon das
 * `OfflineBanner` – hier nur, was darüber hinausgeht. Feste IDs: Ein Hinweis wird ersetzt, nie gestapelt.
 */

import { createTranslator } from 'next-intl'
import { toast } from 'sonner'
import { currentLocale } from '@/lib/i18n/format'
import { nachrichten } from '@/lib/i18n/messages'

/** Der Cache-Hinweis kommt bei einer Störung nicht bei jedem Laden erneut */
const CACHE_HINWEIS_ABSTAND_MS = 5 * 60_000
let letzterCacheHinweis: number | null = null

/** Texte in der Sprache der Seite (#414) – die Funktionen laufen außerhalb von React */
function hinweisT() {
  const locale = currentLocale()
  return createTranslator({ locale, messages: nachrichten(locale), namespace: 'allgemein.offlineHinweis' })
}

/**
 * Anzeige aus dem Cache, obwohl das Gerät online ist (Server gestört, Netz ohne Daten).
 * Offline bleibt der Hinweis aus: Das sagt schon das Banner.
 */
export function showCacheToast(description: string): void {
  if (isOffline()) return
  const jetzt = Date.now()
  if (letzterCacheHinweis !== null && jetzt - letzterCacheHinweis < CACHE_HINWEIS_ABSTAND_MS) return
  letzterCacheHinweis = jetzt
  toast.warning(hinweisT()('cacheTitel'), { id: 'anzeige-aus-cache', description })
}

/**
 * Bestätigung nach Speichern/Löschen, wenn die Änderung in der Warteschlange liegt.
 * Nicht beim Abhaken: Dort genügen `UndoToast` und Banner.
 */
export function showQueuedToast(opts?: { description?: string }): void {
  const t = hinweisT()
  toast.info(t('gespeichertTitel'), {
    id: 'offline-gespeichert',
    description: opts?.description ?? t('gespeichertText'),
  })
}

/**
 * Prüft, ob der Browser sicher offline ist (best effort).
 */
export function isOffline(): boolean {
  return typeof navigator !== 'undefined' && !navigator.onLine
}
