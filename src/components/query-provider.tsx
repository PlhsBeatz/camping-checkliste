'use client'

import { QueryClientProvider } from '@tanstack/react-query'
import { useEffect, useState, type ReactNode } from 'react'
import { OUTBOX_SYNCED_EVENT_NAME } from '@/lib/offline-sync'
import { createQueryClient } from '@/lib/query-client'
import { queryKeys } from '@/lib/query-keys'

/** Ein QueryClient pro Browser-Tab (#246). */
export function QueryProvider({ children }: { children: ReactNode }) {
  const [client] = useState(createQueryClient)

  // Nach dem Abgleich gilt der Stand des Servers: Angezeigtes neu laden, den Rest beim nächsten Öffnen
  useEffect(() => {
    const onSynced = () => void client.invalidateQueries({ queryKey: queryKeys.optimierungen.all })
    window.addEventListener(OUTBOX_SYNCED_EVENT_NAME, onSynced)
    return () => window.removeEventListener(OUTBOX_SYNCED_EVENT_NAME, onSynced)
  }, [client])

  return <QueryClientProvider client={client}>{children}</QueryClientProvider>
}
