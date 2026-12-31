import type { CampingplatzAddressResolve, PlacePhotoForPicker } from '@/components/campingplatz-address-autocomplete'
import { apiFehlertext } from '@/lib/api-fehlertext'

type Antwort = {
  success: boolean
  error?: string
  data?: { resolve: CampingplatzAddressResolve; photos: PlacePhotoForPicker[] }
}

/** Ort hinter einem Google-Maps-Link; `error` mit Anzeigetext, falls der Server einen nennt. */
export async function ladeOrtAusLink(
  url: string
): Promise<{ ort: CampingplatzAddressResolve; fotos: PlacePhotoForPicker[] } | { error: string | null }> {
  try {
    const res = await fetch('/api/google-place-from-link', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url }),
    })
    const json = (await res.json()) as Antwort
    if (!json.success || !json.data) return { error: apiFehlertext(json) || null }
    const { resolve, photos } = json.data
    return { ort: resolve, fotos: photos }
  } catch {
    return { error: null }
  }
}
