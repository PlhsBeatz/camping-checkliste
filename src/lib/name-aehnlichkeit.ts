/** Einfacher Namensvergleich für Vorschläge (Kategorie, „Gepackt für“) */

export function normalizeName(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9äöüß]+/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

export function tokens(s: string): string[] {
  return normalizeName(s).split(' ').filter((t) => t.length >= 2)
}

export function tokenOverlap(a: string, b: string): number {
  const ta = new Set(tokens(a))
  const tb = tokens(b)
  if (ta.size === 0 || tb.length === 0) return 0
  let hit = 0
  for (const t of tb) if (ta.has(t)) hit++
  return hit / Math.max(ta.size, tb.length)
}
