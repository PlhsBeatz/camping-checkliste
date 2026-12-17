import { buildPlacesPhotoMediaUrl } from '@/lib/places-photo'
import { googleFetch } from '@/lib/google-api-fetch'
import { teamR2Key } from '@/lib/r2-team'

const IMPORT_MAX_PX = 1600

function extFromContentType(ct: string): string {
  if (ct.includes('png')) return 'png'
  if (ct.includes('webp')) return 'webp'
  if (ct.includes('gif')) return 'gif'
  return 'jpg'
}

/** Bild von Google Places (new) laden — ohne Upload nach R2 (Aufrufer optimiert und speichert). */
export async function fetchGooglePlacePhotoBytes(opts: {
  apiKey: string
  /** Team für die Nutzungsmessung (#403) */
  mandantId: string
  googlePhotoName: string
}): Promise<{ data: Uint8Array; contentType: string } | null> {
  const url = buildPlacesPhotoMediaUrl(opts.googlePhotoName, IMPORT_MAX_PX, opts.apiKey)
  const res = await googleFetch('places_photo', opts.mandantId, url, { redirect: 'follow', headers: { Accept: 'image/*' } })
  if (!res.ok) return null
  const buf = new Uint8Array(await res.arrayBuffer())
  if (buf.byteLength === 0) return null
  const contentType = res.headers.get('content-type') || 'image/jpeg'
  return { data: buf, contentType }
}

/** R2-Schlüssel eines Campingplatz-Fotos im Team-Bereich: `m/<team>/cp/<platz>/<foto>.<ext>` (#407) */
export function buildCampingplatzFotoObjectKey(
  mandantId: string,
  campingplatzId: string,
  fotoId: string,
  contentType: string
): string {
  const ext = extFromContentType(contentType)
  return teamR2Key(mandantId, `cp/${campingplatzId}/${fotoId}.${ext}`)
}
