/**
 * Hilfen für smarte Vorschläge (Inbox). Die Texte der Karte (Button, Folgen, Saison)
 * liegen in messages/de.json (`vorschlaege.*`) und werden in `useSmartSuggestionCopy` gebaut.
 */
import { isRejectedPlatzplanUrl } from '@/lib/platzplan-url'
import type { SmartSuggestion } from '@/lib/smart-suggestions'

const GENERIC_PLATZPLAN_ANCHORS = new Set([
  'link',
  'embed',
  'sitemap',
  'nav',
  'vorschlag',
])

export function displayBegruendung(s: SmartSuggestion): string {
  const raw = s.begruendung ?? ''
  return raw
    .replace(/\buebergang\b/gi, 'Übergang')
    .replace(/\bsommer\b/g, 'Sommer')
    .replace(/\bwinter\b/g, 'Winter')
}

/** Ziel-Urlaub eines Packlisten-Vorschlags: Titel, `current` (aktueller/nächster) oder `null` */
export function packingTargetVacation(s: SmartSuggestion): { titel: string } | 'current' | null {
  if (s.kind !== 'packing_add' && s.kind !== 'packing_copack') return null
  const titel = String(s.payload.vacation_titel ?? '').trim()
  if (titel) return { titel }
  if (s.kontext_id || s.payload.vacation_id) return 'current'
  return null
}

/** Entweder-oder-Vorschlag mit mehrteiliger Seite (z. B. Sofa und Hocker)? */
export function xorHasBundle(s: SmartSuggestion): boolean {
  const rawOptions = s.payload.options
  return (
    Array.isArray(rawOptions) &&
    rawOptions.some((o) => {
      if (!o || typeof o !== 'object') return false
      const ids = (o as { gegenstand_ids?: unknown; ids?: unknown }).gegenstand_ids ??
        (o as { ids?: unknown }).ids
      return Array.isArray(ids) && ids.length > 1
    })
  )
}

export function filenameFromUrl(url: string): string {
  try {
    const u = new URL(url)
    const last = decodeURIComponent(u.pathname.split('/').filter(Boolean).pop() ?? '')
    if (last && !/^(index|default)\.(html?|php|aspx?)$/i.test(last)) {
      return last.replace(/\+/g, ' ')
    }
    return u.hostname.replace(/^www\./i, '')
  } catch {
    return url
  }
}

function isGenericPlatzplanAnchor(value: string): boolean {
  const a = value.trim().toLowerCase()
  if (!a || a.length < 2) return true
  if (GENERIC_PLATZPLAN_ANCHORS.has(a)) return true
  if (/^https?:\/\//i.test(a)) return true
  return false
}

export function platzplanDisplayLabel(
  url: string,
  opts?: { title?: string; anchor?: string }
): string {
  const title = opts?.title?.trim() ?? ''
  if (title && !isGenericPlatzplanAnchor(title)) return title
  const anchor = opts?.anchor?.trim() ?? ''
  if (anchor && !isGenericPlatzplanAnchor(anchor)) return anchor
  return filenameFromUrl(url)
}

export type PlatzplanChoice = {
  url: string
  label: string
  isRecommended: boolean
}

export function platzplanChoices(s: SmartSuggestion): PlatzplanChoice[] {
  if (s.kind !== 'platzplan') return []
  const primary = String(s.payload.url ?? '').trim()
  const out: PlatzplanChoice[] = []
  const seen = new Set<string>()
  const add = (url: string, label: string, isRecommended: boolean) => {
    if (!url || seen.has(url) || isRejectedPlatzplanUrl(url)) return
    seen.add(url)
    out.push({ url, label, isRecommended })
  }

  const raw = s.payload.candidates
  const byUrl = new Map<string, { title?: string; anchor?: string }>()
  if (Array.isArray(raw)) {
    for (const c of raw) {
      if (!c || typeof c !== 'object') continue
      const rec = c as { url?: unknown; anchor?: unknown; title?: unknown }
      const url = String(rec.url ?? '').trim()
      if (!url) continue
      byUrl.set(url, {
        title: String(rec.title ?? '').trim() || undefined,
        anchor: String(rec.anchor ?? '').trim() || undefined,
      })
    }
  }

  if (primary) {
    const meta = byUrl.get(primary)
    add(primary, platzplanDisplayLabel(primary, meta), true)
  }
  for (const [url, meta] of byUrl) {
    add(url, platzplanDisplayLabel(url, meta), url === primary)
  }
  const first = out[0]
  if (first && !out.some((c) => c.isRecommended)) {
    first.isRecommended = true
  }
  return out
}
