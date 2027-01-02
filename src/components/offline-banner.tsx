'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { CloudOff, RefreshCw, AlertCircle, AlertTriangle, RotateCcw, X } from 'lucide-react'
import { Aufklappen } from '@/components/aufklappen'
import { Button } from '@/components/ui/button'
import {
  getSyncQueueStats,
  getSyncQueueEntries,
  deleteSyncQueueEntry,
  retrySyncQueueEntry,
  processSyncQueue,
  subscribeToOnlineStatus,
  OUTBOX_SYNCED_EVENT_NAME,
  OUTBOX_CHANGED_EVENT_NAME,
} from '@/lib/offline-sync'
import type { SyncQueueEntry } from '@/lib/offline-db'
import { naechsteSyncWiederholung } from '@/lib/sync-wiederholung'
import { cn } from '@/lib/utils'
import { formatDateTime } from '@/lib/i18n/format'

/**
 * Globaler Offline-/Sync-Status-Banner.
 *
 * - Zeigt sich, sobald der Browser offline ist ODER ausstehende Sync-Einträge da sind.
 * - Erlaubt dem User, einen manuellen Resync zu starten ("Erneut versuchen").
 * - Zeigt eine ausklappbare Detailansicht der Outbox mit "Verwerfen"-Knöpfen.
 * - Vom Server abgelehnte Einträge (4xx) bleiben sichtbar (rot) und lassen sich
 *   einzeln erneut senden oder verwerfen – nichts geht still verloren.
 */
export function OfflineBanner() {
  const t = useTranslations('allgemein.offlineBanner')
  const tc = useTranslations('common')
  /** Immer mit `true` starten: Server und erster Client-Pass müssen übereinstimmen (Hydration). Echter Status folgt in `useEffect` via `subscribeToOnlineStatus`. */
  const [isOnline, setIsOnline] = useState(true)
  /** Ausstehende (noch zu sendende) Einträge */
  const [queueCount, setQueueCount] = useState(0)
  /** Vom Server abgelehnte Einträge – warten auf Entscheidung des Nutzers */
  const [failedCount, setFailedCount] = useState(0)
  const [showDetails, setShowDetails] = useState(false)
  const [entries, setEntries] = useState<SyncQueueEntry[]>([])
  const [isProcessing, setIsProcessing] = useState(false)
  const [resultMsg, setResultMsg] = useState<string | null>(null)
  /** Kurzes Erfolgs-Feedback auf dem Handy, bevor der Banner nach leerer Outbox verschwindet. */
  const [successFlash, setSuccessFlash] = useState<string | null>(null)
  const successFlashTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  /** Erneuter automatischer Sync-Versuch: Zähler löst den Effekt aus, Versuch-Nr. bestimmt den Abstand */
  const [syncAnstoss, setSyncAnstoss] = useState(0)
  const wiederholungRef = useRef(0)
  const wiederholungTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const refresh = useCallback(async () => {
    try {
      const stats = await getSyncQueueStats()
      setQueueCount(stats.pending)
      setFailedCount(stats.failed)
      if (showDetails) {
        const list = await getSyncQueueEntries()
        setEntries(list)
      }
    } catch {
      /* ignore */
    }
  }, [showDetails])

  const refreshRef = useRef(refresh)
  refreshRef.current = refresh

  const clearSuccessFlash = useCallback(() => {
    if (successFlashTimerRef.current) {
      clearTimeout(successFlashTimerRef.current)
      successFlashTimerRef.current = null
    }
    setSuccessFlash(null)
  }, [])

  const showSuccessFlash = useCallback(
    (msg: string) => {
      clearSuccessFlash()
      setSuccessFlash(msg)
      successFlashTimerRef.current = setTimeout(() => {
        successFlashTimerRef.current = null
        setSuccessFlash(null)
      }, 1800)
    },
    [clearSuccessFlash]
  )

  useEffect(() => {
    void refresh()
    return subscribeToOnlineStatus((online) => {
      setIsOnline(online)
      // Neue Verbindung: Wiederholungen wieder mit kurzem Abstand beginnen
      wiederholungRef.current = 0
      // Ergebnis des letzten Syncs nicht in eine neue Offline-Phase mitschleppen.
      if (!online) {
        setResultMsg(null)
        clearSuccessFlash()
      }
      void refresh()
    })
  }, [refresh, clearSuccessFlash])

  // App wieder sichtbar (z. B. nach dem Kontrollzentrum am Handy): offene Einträge erneut senden
  useEffect(() => {
    if (typeof document === 'undefined') return
    const onVis = () => {
      if (document.visibilityState !== 'visible' || !navigator.onLine) return
      wiederholungRef.current = 0
      setSyncAnstoss((n) => n + 1)
    }
    document.addEventListener('visibilitychange', onVis)
    return () => document.removeEventListener('visibilitychange', onVis)
  }, [])

  useEffect(() => {
    return () => {
      if (successFlashTimerRef.current) clearTimeout(successFlashTimerRef.current)
    }
  }, [])

  // Outbox-Änderungen (Eintrag hinzugefügt/entfernt) → Zähler live aktualisieren.
  useEffect(() => {
    if (typeof window === 'undefined') return
    const onOutboxChanged = () => void refreshRef.current()
    const onOutboxSynced = () => void refreshRef.current()
    window.addEventListener(OUTBOX_CHANGED_EVENT_NAME, onOutboxChanged)
    window.addEventListener(OUTBOX_SYNCED_EVENT_NAME, onOutboxSynced)
    return () => {
      window.removeEventListener(OUTBOX_CHANGED_EVENT_NAME, onOutboxChanged)
      window.removeEventListener(OUTBOX_SYNCED_EVENT_NAME, onOutboxSynced)
    }
  }, [])

  const applySyncResult = useCallback(
    (r: { ok: number; failed: number; remaining: number }) => {
      if (typeof window !== 'undefined' && r.ok > 0) {
        window.dispatchEvent(new CustomEvent(OUTBOX_SYNCED_EVENT_NAME))
      }
      if (r.ok > 0 && r.failed === 0) {
        setResultMsg(t('gesendet', { count: r.ok }))
        if (r.remaining === 0) {
          showSuccessFlash(t('gesendetKurz', { count: r.ok }))
        }
      } else if (r.failed > 0) {
        setResultMsg(
          r.ok > 0
            ? t('teilweise', { ok: r.ok, failed: r.failed })
            : t('nichtGesendetDetails', { count: r.failed })
        )
      } else if (r.remaining === 0 && r.ok === 0 && r.failed === 0) {
        setResultMsg(null)
      }
    },
    [showSuccessFlash, t]
  )

  /**
   * Sobald wieder online und Outbox nicht leer: automatisch synchronisieren. Bleiben danach Einträge
   * offen (meist: Netz meldet sich vor den Daten), mit wachsendem Abstand erneut versuchen.
   */
  useEffect(() => {
    if (!isOnline || queueCount <= 0) return
    let cancelled = false
    void (async () => {
      setIsProcessing(true)
      setResultMsg(null)
      clearSuccessFlash()
      let offen = 0
      try {
        const r = await processSyncQueue()
        offen = r.remaining
        if (!cancelled) applySyncResult(r)
      } catch {
        offen = queueCount
      } finally {
        setIsProcessing(false)
        // Immer aktualisieren – auch wenn der Effect durch schnelles online/offline
        // abgebrochen wurde, sonst bleibt der Zähler hängen.
        await refreshRef.current()
      }
      if (cancelled) return
      if (offen === 0) {
        wiederholungRef.current = 0
        return
      }
      const warten = naechsteSyncWiederholung(wiederholungRef.current)
      if (warten === null) return
      wiederholungRef.current += 1
      wiederholungTimerRef.current = setTimeout(() => {
        wiederholungTimerRef.current = null
        setSyncAnstoss((n) => n + 1)
      }, warten)
    })()
    return () => {
      cancelled = true
      if (wiederholungTimerRef.current) {
        clearTimeout(wiederholungTimerRef.current)
        wiederholungTimerRef.current = null
      }
    }
  }, [isOnline, queueCount, syncAnstoss, applySyncResult, clearSuccessFlash])

  // Bei jedem Öffnen der Detail-Ansicht Liste neu laden
  useEffect(() => {
    if (showDetails) void refresh()
  }, [showDetails, refresh])

  // Service-Worker-Trigger lauschen (Background Sync) → Liste aktualisieren
  useEffect(() => {
    if (typeof navigator === 'undefined' || !navigator.serviceWorker) return
    const handler = () => {
      void refresh()
    }
    navigator.serviceWorker.addEventListener('message', handler)
    return () => navigator.serviceWorker.removeEventListener('message', handler)
  }, [refresh])

  const handleResync = async () => {
    setIsProcessing(true)
    setResultMsg(null)
    clearSuccessFlash()
    try {
      const r = await processSyncQueue()
      applySyncResult(r)
      if (r.failed > 0 && r.remaining > 0 && r.ok === 0) {
        setResultMsg(t('nichtGesendet', { count: r.failed }))
      } else if (r.remaining === 0 && r.ok === 0 && r.failed === 0) {
        setResultMsg(t('nichtsOffen'))
      }
    } finally {
      setIsProcessing(false)
      await refresh()
    }
  }

  const handleDiscard = async (id: number) => {
    await deleteSyncQueueEntry(id)
    await refresh()
  }

  /** Abgelehnten Eintrag zurück in die Warteschlange und sofort senden */
  const handleRetryEntry = async (id: number) => {
    await retrySyncQueueEntry(id)
    await handleResync()
  }

  const hasFailed = failedCount > 0
  /** Rote Darstellung nur, solange gerade nichts anderes (Sync, Erfolg) angezeigt wird */
  const showFailedState = isOnline && hasFailed && !isProcessing && !successFlash
  const visible =
    !isOnline || queueCount > 0 || hasFailed || isProcessing || successFlash != null

  const changeCountLabel = t('anzahl', { count: queueCount })
  const mobileStatusText = !isOnline
    ? queueCount > 0
      ? changeCountLabel
      : t('offlineMode')
    : successFlash
      ? successFlash
      : isProcessing
        ? t('sendet')
        : hasFailed
          ? t('nichtGesendet', { count: failedCount })
          : changeCountLabel
  const statusAriaLabel = buildStatusAriaLabel(t, {
    isOnline,
    queueCount,
    failedCount,
    isProcessing,
    resultMsg,
    successFlash,
  })

  return (
    <div
      className={cn(
        // Platz rechts (pr) reservieren, damit der schwebende FAB-Button frei bleibt.
        // Nur die Karte selbst ist klickbar (pointer-events-none hier, -auto auf der Karte).
        'pointer-events-none fixed inset-x-0 bottom-0 z-50 flex justify-center pl-2 pr-[4.25rem] sm:pl-3 sm:pr-[5.5rem] pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-1',
        // Schwebendes Overlay – verschiebt nie den Seiteninhalt; sanftes Ein-/Ausblenden.
        'transition-all duration-300 ease-out',
        visible
          ? 'translate-y-0 opacity-100'
          : 'translate-y-[calc(100%+1rem)] opacity-0'
      )}
      role="status"
      aria-live="polite"
      aria-hidden={!visible}
      aria-label={visible ? statusAriaLabel : undefined}
    >
    <div
      className={cn(
        'w-full max-w-2xl rounded-xl border shadow-lg backdrop-blur',
        visible && 'pointer-events-auto',
        !isOnline
          ? 'bg-amber-100/95 border-amber-300'
          : showFailedState
            ? 'bg-red-50/95 border-red-200'
            : 'bg-blue-50/95 border-blue-200'
      )}
    >
      <div className="px-2.5 py-1.5 sm:px-3 sm:py-2 flex items-center gap-1.5 sm:gap-2 text-xs sm:text-sm">
        {!isOnline ? (
          <CloudOff className="h-3.5 w-3.5 sm:h-4 sm:w-4 text-amber-700 flex-shrink-0" aria-hidden />
        ) : showFailedState ? (
          <AlertTriangle className="h-3.5 w-3.5 sm:h-4 sm:w-4 text-red-700 flex-shrink-0" aria-hidden />
        ) : (
          <AlertCircle className="h-3.5 w-3.5 sm:h-4 sm:w-4 text-blue-700 flex-shrink-0" aria-hidden />
        )}
        <div className="flex-1 min-w-0">
          <span
            className={cn(
              'font-medium truncate block',
              !isOnline ? 'text-amber-900' : showFailedState ? 'text-red-900' : 'text-blue-900'
            )}
          >
            <span className="sm:hidden">{mobileStatusText}</span>
            <span className="hidden sm:inline">
              {!isOnline ? (
                <>
                  {t('offlineMode')}
                  {queueCount > 0 && (
                    <>
                      {' '}
                      {t('pendingSync', { count: queueCount })}
                    </>
                  )}
                </>
              ) : successFlash ? (
                resultMsg ?? successFlash
              ) : isProcessing ? (
                t('sendetAnzahl', { count: queueCount })
              ) : hasFailed ? (
                queueCount > 0
                  ? t('abgelehntUndOffen', { count: failedCount, offen: queueCount })
                  : t('abgelehnt', { count: failedCount })
              ) : queueCount > 0 ? (
                t('offen', { count: queueCount })
              ) : null}
            </span>
          </span>
          {isOnline && resultMsg && !successFlash && !hasFailed && (
            <span className="hidden sm:inline ml-2 text-xs text-muted-foreground">
              {resultMsg}
            </span>
          )}
        </div>
        {(queueCount > 0 || hasFailed) && !successFlash && (
          <>
            {queueCount > 0 && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-7 w-7 sm:w-auto px-0 sm:px-2 flex-shrink-0"
              onClick={handleResync}
              disabled={isProcessing || !isOnline}
              aria-label={t('retry')}
            >
              <RefreshCw
                className={cn('h-3.5 w-3.5 sm:mr-1', isProcessing && 'animate-spin')}
                aria-hidden
              />
              <span className="hidden sm:inline">{t('retry')}</span>
            </Button>
            )}
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="h-7 px-2 text-xs flex-shrink-0"
              onClick={() => setShowDetails((v) => !v)}
            >
              <span className="sm:hidden">{showDetails ? '×' : '…'}</span>
              <span className="hidden sm:inline">{showDetails ? tc('close') : tc('details')}</span>
            </Button>
          </>
        )}
      </div>

      <Aufklappen offen={showDetails && entries.length > 0}>
        <div className="px-3 pb-3 pt-1 space-y-1.5 max-h-64 overflow-y-auto">
          {sortFailedFirst(entries).map((e) => {
            const failed = e.status === 'failed'
            return (
            <div
              key={e.id}
              className={cn(
                'flex items-center gap-2 text-xs py-1.5 px-2 rounded border',
                failed ? 'bg-red-50 border-red-200' : 'bg-card/70 border-subtle'
              )}
            >
              <div className="flex-1 min-w-0">
                <div className="font-medium truncate">
                  {humanLabel(t, e)}
                </div>
                <div className="text-muted-foreground">
                  {formatDateTime(new Date(e.timestamp))}
                  {!failed && e.attempts && e.attempts > 0 ? ` · ${t('attempts', { count: e.attempts })}` : ''}
                  {!failed && e.lastError ? ` · ${e.lastError}` : ''}
                </div>
                {failed && (
                  <div className="text-red-800 break-words">
                    {e.httpStatus
                      ? t('rejectedWithStatus', { status: e.httpStatus, error: e.lastError ?? t('unknownError') })
                      : t('rejected', { error: e.lastError ?? t('unknownError') })}
                  </div>
                )}
              </div>
              {failed && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-6 px-2 text-xs"
                  onClick={() => e.id != null && void handleRetryEntry(e.id)}
                  disabled={isProcessing || !isOnline}
                  aria-label={t('eintragSenden')}
                >
                  <RotateCcw className="h-3 w-3 sm:mr-1" aria-hidden />
                  <span className="hidden sm:inline">{t('resend')}</span>
                </Button>
              )}
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="h-6 px-2 text-xs"
                onClick={() => e.id != null && void handleDiscard(e.id)}
                aria-label={t('eintragVerwerfen')}
              >
                <X className="h-3 w-3" aria-hidden />
              </Button>
            </div>
            )
          })}
        </div>
      </Aufklappen>
    </div>
    </div>
  )
}

type BannerT = ReturnType<typeof useTranslations<'allgemein.offlineBanner'>>

/** Abgelehnte Einträge oben – sie brauchen eine Entscheidung */
function sortFailedFirst(list: SyncQueueEntry[]): SyncQueueEntry[] {
  return [...list].sort(
    (a, b) => Number(b.status === 'failed') - Number(a.status === 'failed') || a.timestamp - b.timestamp
  )
}

function buildStatusAriaLabel(t: BannerT, opts: {
  isOnline: boolean
  queueCount: number
  failedCount: number
  isProcessing: boolean
  resultMsg: string | null
  successFlash: string | null
}): string {
  const { isOnline, queueCount, failedCount, isProcessing, resultMsg, successFlash } = opts
  if (!isOnline) {
    if (queueCount > 0) {
      return `${t('offlineMode')} ${t('pendingSync', { count: queueCount })}`
    }
    return t('offlineMode')
  }
  if (successFlash) return successFlash
  if (isProcessing) {
    return t('sendetAnzahl', { count: queueCount })
  }
  if (failedCount > 0) {
    return t('abgelehnt', { count: failedCount })
  }
  if (queueCount > 0) {
    return t('offen', { count: queueCount })
  }
  return resultMsg ?? ''
}

function humanLabel(t: BannerT, e: SyncQueueEntry): string {
  const action = e.action.toUpperCase()
  const aktion =
    action === 'POST' || action === 'PUT' || action === 'PATCH' || action === 'DELETE'
      ? t(`aktion.${action}`)
      : action
  switch (e.table) {
    case 'packing-items':
    case 'equipment-items':
    case 'optimierungen':
    case 'hauptkategorien':
      return `${t(`eintrag.${e.table}`)} · ${aktion}`
    case 'packing-items-toggle-mitreisender':
    case 'packing-items-set-mitreisender-anzahl':
    case 'packing-items-confirm-vorgemerkt':
    case 'packing-items-batch':
    case 'checklisten-eintrag-erledigt':
    case 'packing-items-toggle-gruppe':
    case 'packing-items-toggle-mitreisender-batch':
    case 'packing-items-pauschal-gruppen':
    case 'equipment-items-replace':
    case 'equipment-items-batch-update':
    case 'equipment-items-batch-delete':
    case 'equipment-items-batch-restore':
    case 'pack-status-entry-weight':
    case 'vacation-transports':
      return t(`eintrag.${e.table}`)
    default:
      return t('eintrag.sonstiges')
  }
}
