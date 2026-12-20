/**
 * Hilfsfunktionen für einheitliche Offline-Hinweise im UI.
 *
 * Die UI-Seite ruft `showOfflineToast()` aus einem Catch-Block, wenn ein Lese-Pfad auf den
 * Cache zurückgefallen ist, oder einen Mutations-Fehler offline behandelt.
 */

import { createTranslator } from 'next-intl'
import { toast } from '@/hooks/use-toast'
import { currentLocale } from '@/lib/i18n/format'
import { nachrichten } from '@/lib/i18n/messages'

/** Texte in der Sprache der Seite (#414) – die Funktionen laufen außerhalb von React */
function hinweisT() {
  const locale = currentLocale()
  return createTranslator({ locale, messages: nachrichten(locale), namespace: 'allgemein.offlineHinweis' })
}

/**
 * Standard-Hinweis: "Offline – Anzeige aus dem Cache".
 */
export function showOfflineToast(opts?: {
  description?: string
  title?: string
}): void {
  const t = hinweisT()
  toast({
    title: opts?.title ?? t('cacheTitel'),
    description: opts?.description ?? t('cacheText'),
  })
}

/**
 * Hinweis nach Offline-Mutation: "Wird bei Wiederverbindung gesendet".
 */
export function showQueuedToast(opts?: {
  description?: string
  title?: string
}): void {
  const t = hinweisT()
  toast({
    title: opts?.title ?? t('gespeichertTitel'),
    description: opts?.description ?? t('gespeichertText'),
  })
}

/**
 * Hinweis nach erfolgreichem Reconnect-Sync.
 */
export function showSyncedToast(count: number): void {
  if (count <= 0) return
  const t = hinweisT()
  toast({
    title: t('synchronisiertTitel'),
    description: t('synchronisiertText', { anzahl: count }),
  })
}

/**
 * Generischer "etwas ging offline schief"-Toast – Variante mit Fehlermeldung.
 */
export function showOfflineErrorToast(message?: string): void {
  const t = hinweisT()
  toast({
    title: t('fehlerTitel'),
    description: message ?? t('fehlerText'),
    variant: 'destructive',
  })
}

/**
 * Prüft, ob der Browser sicher offline ist (best effort).
 */
export function isOffline(): boolean {
  return typeof navigator !== 'undefined' && !navigator.onLine
}
