'use client'

import { useCallback, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useAuth } from '@/components/auth-provider'
import { activateOfflineUser, countUnsentChanges } from '@/lib/offline-db'
import { processSyncQueue } from '@/lib/offline-sync'

export type TeamWechselErgebnis =
  | { status: 'ok' }
  /** Outbox nicht leer (auch nach Sendeversuch) – Nutzer muss bestätigen, dass sie verworfen wird */
  | { status: 'ungesendet'; anzahl: number }
  | { status: 'fehler'; code?: string }

async function ungesendet(): Promise<number> {
  try {
    return await countUnsentChanges()
  } catch {
    // Nicht zählbar: lieber nachfragen als still verwerfen
    return 1
  }
}

/**
 * Aktives Team wechseln (#405): zuerst die Outbox senden (offline: melden), dann neues JWT holen,
 * Offline-Daten des alten Teams löschen und die App neu laden – das leert Query-Cache und Zustände
 * und schließt die Packlisten-Verbindungen (Durable Object) des alten Teams.
 */
export function useTeamWechsel() {
  const { user } = useAuth()
  const queryClient = useQueryClient()
  const [wechseltZu, setWechseltZu] = useState<string | null>(null)

  const wechseln = useCallback(
    async (mandantId: string, opts: { ungesendetVerwerfen?: boolean } = {}): Promise<TeamWechselErgebnis> => {
      if (!user || mandantId === user.mandant?.id) return { status: 'ok' }
      setWechseltZu(mandantId)
      try {
        if (!opts.ungesendetVerwerfen) {
          if (typeof navigator === 'undefined' || navigator.onLine) {
            try {
              await processSyncQueue()
            } catch {
              /* bleibt in der Outbox – unten gemeldet */
            }
          }
          const anzahl = await ungesendet()
          if (anzahl > 0) return { status: 'ungesendet', anzahl }
        }

        let res: Response
        try {
          res = await fetch('/api/auth/team-wechseln', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ mandantId }),
          })
        } catch {
          return { status: 'fehler', code: 'offline' }
        }
        if (!res.ok) {
          const data = (await res.json().catch(() => ({}))) as { code?: string }
          return { status: 'fehler', code: data.code }
        }

        try {
          await activateOfflineUser(user.id, mandantId, { ungesendetVerwerfen: opts.ungesendetVerwerfen })
        } catch (err) {
          console.warn('Offline-Daten des Teams aktivieren fehlgeschlagen:', err)
        }
        queryClient.clear()
        window.location.assign('/')
        return { status: 'ok' }
      } finally {
        setWechseltZu(null)
      }
    },
    [user, queryClient]
  )

  return { wechseln, wechseltZu }
}
