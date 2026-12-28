import { getCloudflareContext } from '@opennextjs/cloudflare'
import type { CloudflareEnv } from '@/lib/db/client'
import { notifyIntegrationChange } from '@/lib/integration-events'
import { notifyPackingSyncChange } from '@/lib/packing-sync'

/** Geöffnete Packlisten und Integrationen über Änderungen an mehreren Urlauben informieren */
export async function meldePacklistenAenderung(mandantId: string, urlaubIds: string[]): Promise<void> {
  if (urlaubIds.length === 0) return
  try {
    const env = (await getCloudflareContext({ async: true })).env as unknown as CloudflareEnv
    for (const urlaubId of urlaubIds) {
      await notifyPackingSyncChange(env, mandantId, urlaubId)
      await notifyIntegrationChange(env, mandantId, urlaubId)
    }
  } catch (err) {
    // Die Daten sind gespeichert – eine verpasste Meldung holt der nächste Abruf nach
    console.warn('Packlisten-Meldung fehlgeschlagen:', err)
  }
}
