/**
 * Zentrale Prüfung vor jedem Fremd-API-Aufruf (#255): Modul im Team wirksam, Kontingent nicht erschöpft.
 * Wirft `ApiError` (403 `module_disabled` / 429 `quota_exceeded`) – in Routen wird daraus die Antwort,
 * in Hintergrundaufgaben (Tageslauf, Foto-Import) bricht nur dieser Schritt ab.
 */
import { getDB } from '@/lib/db/client'
import { pruefeFremdApiZugang } from '@/lib/db/module'
import { modulFuerNutzung } from '@/lib/module'

export async function pruefeFremdApi(mandantId: string, nutzung: string): Promise<void> {
  const modul = modulFuerNutzung(nutzung)
  if (!modul) return
  const db = await getDB()
  await pruefeFremdApiZugang(db, mandantId, modul, process.env as Record<string, unknown>)
}
