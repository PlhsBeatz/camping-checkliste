'use client'

import { useEffect, useRef } from 'react'
import type { PackingSyncMessage } from '@/lib/packing-sync'

/** Broadcasts bündeln (z. B. mehrere Outbox-Syncs nach Reconnect) */
const SYNC_DEBOUNCE_MS = 280
const PING_INTERVAL_MS = 30_000

/**
 * WebSocket-Hook für Echtzeit-Sync der Packliste via Durable Object.
 * `onUpdate` erhält optional die Sync-Nachricht (Delta-Patch oder Full-Reload) und die
 * Empfangszeit der letzten gebündelten Nachricht.
 * Nach einer Unterbrechung meldet der Hook selbst „Liste geändert“: Was in der Zwischenzeit
 * gesendet wurde, ist verloren (#554).
 */
export function usePackingSync(
  vacationId: string | null,
  onUpdate: (message?: PackingSyncMessage, empfangenUm?: number) => void
): void {
  const onUpdateRef = useRef(onUpdate)
  onUpdateRef.current = onUpdate

  useEffect(() => {
    if (!vacationId) return

    const protocol = typeof window !== 'undefined' && window.location.protocol === 'https:' ? 'wss:' : 'ws:'
    const base = typeof window !== 'undefined' ? window.location.host : ''
    const wsUrl = `${protocol}//${base}/api/packing-sync/ws?vacationId=${encodeURIComponent(vacationId)}`

    let ws: WebSocket | null = null
    let reconnectTimeout: ReturnType<typeof setTimeout>
    let pingInterval: ReturnType<typeof setInterval> | null = null
    let reconnectDelay = 3000
    let debounceTimeout: ReturnType<typeof setTimeout> | null = null
    /** Patches in der Debounce-Fenster sammeln; Full-Reload überschreibt. */
    let pending: PackingSyncMessage | undefined
    let empfangenUm = 0
    /** Verbindung war getrennt oder kam nicht zustande – Nachrichten können fehlen */
    let unterbrochen = false

    const flushUpdate = () => {
      const msg = pending
      pending = undefined
      onUpdateRef.current(msg, empfangenUm)
    }

    const scheduleUpdate = (message: PackingSyncMessage) => {
      empfangenUm = Date.now()
      if (message.type === 'packing-list-changed') {
        pending = message
      } else if (message.type === 'packing-patch') {
        if (pending?.type === 'packing-list-changed') {
          // Full-Reload hat Vorrang
        } else if (pending?.type === 'packing-patch') {
          pending = {
            type: 'packing-patch',
            patches: [...pending.patches, ...message.patches],
          }
        } else {
          pending = message
        }
      }

      if (debounceTimeout) clearTimeout(debounceTimeout)
      debounceTimeout = setTimeout(() => {
        debounceTimeout = null
        flushUpdate()
      }, SYNC_DEBOUNCE_MS)
    }

    const connect = () => {
      try {
        ws = new WebSocket(wsUrl)
        // Backoff erst nach erfolgreichem Verbindungsaufbau zurücksetzen –
        // sonst fragt ein abgelehnter Client (401/403) alle ~3 s erneut an
        ws.onopen = () => {
          reconnectDelay = 3000
          if (unterbrochen) {
            unterbrochen = false
            scheduleUpdate({ type: 'packing-list-changed' })
          }
        }
        ws.onmessage = (event) => {
          try {
            const data = JSON.parse(event.data as string) as PackingSyncMessage
            if (data?.type === 'packing-list-changed' || data?.type === 'packing-patch') {
              scheduleUpdate(data)
            }
          } catch {
            // Kein JSON – ignorieren
          }
        }
        ws.onclose = () => {
          ws = null
          unterbrochen = true
          if (pingInterval) {
            clearInterval(pingInterval)
            pingInterval = null
          }
          // Reconnect mit einfachem Backoff + Jitter
          const jitter = Math.floor(Math.random() * 500)
          reconnectTimeout = setTimeout(connect, reconnectDelay + jitter)
          reconnectDelay = Math.min(reconnectDelay * 2, 30_000)
        }
        ws.onerror = () => {
          ws?.close()
        }

        if (!pingInterval) {
          pingInterval = setInterval(() => {
            if (ws && ws.readyState === WebSocket.OPEN) {
              try {
                ws.send('ping')
              } catch {
                // Ignorieren, der Reconnect kümmert sich
              }
            }
          }, PING_INTERVAL_MS)
        }
      } catch (err) {
        console.warn('PackingSync WebSocket connect failed:', err)
        const jitter = Math.floor(Math.random() * 500)
        reconnectTimeout = setTimeout(connect, reconnectDelay + jitter)
        reconnectDelay = Math.min(reconnectDelay * 2, 30_000)
      }
    }

    connect()

    return () => {
      clearTimeout(reconnectTimeout)
      if (pingInterval) {
        clearInterval(pingInterval)
      }
      if (debounceTimeout) clearTimeout(debounceTimeout)
      ws?.close()
    }
  }, [vacationId])
}
