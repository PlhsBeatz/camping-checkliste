/**
 * Grundriss-Bilder der Fahrzeuge als Kopie im Team (Sicherheitsreview #417).
 *
 * Der Wohnwagen-Katalog (`wwk/…`) ist teamübergreifend. Wählt ein Team ein Bild für sein Fahrzeug, liegt
 * es unter `m/<team>/grundriss/<fahrzeug>/…` – so ändert und löscht kein Team Bilder, die andere Teams
 * sehen. Den Katalog ergänzt ein Team nur, solange dort für das Modell noch kein Bild liegt.
 */
import type { R2Bucket } from '@cloudflare/workers-types'
import { teamR2Key } from '@/lib/r2-team'

function endung(contentType: string): string {
  return contentType.includes('png') ? 'png' : contentType.includes('webp') ? 'webp' : 'jpg'
}

/** Ordner der Grundriss-Bilder eines Fahrzeugs im Team */
export function teamGrundrissPraefix(mandantId: string, transportId: string): string {
  return teamR2Key(mandantId, `grundriss/${transportId}/`)
}

/** Versionierter Schlüssel (sonst zeigen Browser-Caches nach einem Wechsel oft das alte Bild) */
export function teamGrundrissKey(mandantId: string, transportId: string, contentType: string): string {
  const stamp = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`
  return `${teamGrundrissPraefix(mandantId, transportId)}grundriss-${stamp}.${endung(contentType)}`
}

/** Ältere Grundriss-Bilder des Fahrzeugs entfernen; `behalten` bleibt (ohne: alle) */
export async function loescheTeamGrundrisse(
  bucket: R2Bucket,
  mandantId: string,
  transportId: string,
  behalten?: string
): Promise<void> {
  try {
    const listed = await bucket.list({ prefix: teamGrundrissPraefix(mandantId, transportId) })
    const weg = listed.objects.map((o) => o.key).filter((k) => k && k !== behalten)
    if (weg.length > 0) await bucket.delete(weg)
  } catch (error) {
    console.warn('Alte Grundriss-Bilder des Fahrzeugs nicht entfernt:', error)
  }
}
