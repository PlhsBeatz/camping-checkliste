import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * Wächter für #346: Jede API-Route läuft über `withAuth` aus `src/lib/api-handler.ts`, damit Auth,
 * Rollen, Body-/Query-Prüfung und Fehlerbehandlung an einer Stelle liegen (Voraussetzung für die
 * Mandantentrennung in 2.0.0).
 *
 * - AUSNAHMEN: Routen mit eigener Authentifizierung – bleiben dauerhaft ohne `withAuth`.
 * - NOCH_UMZUSTELLEN: Altbestand. Wird bereichsweise abgebaut; eine umgestellte Route muss hier
 *   entfernt werden (der Test meldet das), neue Routen dürfen nicht hinzukommen.
 */
const API_DIR = join(process.cwd(), 'src', 'app', 'api')

const AUSNAHMEN: Record<string, string> = {
  'auth/login/route.ts': 'Anmeldung – noch keine Sitzung',
  'auth/logout/route.ts': 'Abmeldung muss auch mit ungültiger Sitzung funktionieren',
  'auth/bootstrap/route.ts': 'Ersteinrichtung – noch kein Benutzer',
  'auth/accept-invite/route.ts': 'Einladung über Token, Konto entsteht erst',
  'health/route.ts': 'Uptime-Check ohne Anmeldung, liefert keine Daten',
  'integrations/booking-import/route.ts': 'Integrations-Token (requireIntegrationAuth)',
  'integrations/calendar.ics/route.ts': 'Kalender-Token in der URL',
  'integrations/trip-status/route.ts': 'Integrations-Token (requireIntegrationAuth)',
  'integrations/trip-status/open-items/route.ts': 'Integrations-Token (requireIntegrationAuth)',
  'integrations/vacations/route.ts': 'Integrations-Token (requireIntegrationAuth)',
  'integrations/wartung-status/route.ts': 'Integrations-Token (requireIntegrationAuth)',
  'integrations/cron/daily/route.ts': 'Cron-Aufruf mit INTEGRATION_CRON_SECRET',
  'map-tiles/[source]/[z]/[x]/[y]/route.ts': 'Kachel-Proxy: nur JWT-Prüfung der Middleware, ohne D1 (Free-Tier)',
  'pitch-orientation/route.ts': 'Overpass-Proxy: requireSession ohne D1 (Free-Tier)',
}

const NOCH_UMZUSTELLEN = new Set([
  'admin/camping-fotos/reoptimize/route.ts',
  'admin/data-backup/r2/route.ts',
  'admin/data-export/route.ts',
  'admin/data-import/route.ts',
  'app/releases/route.ts',
  'attention/route.ts',
  'attention/snooze/route.ts',
  'auth/assign-me/route.ts',
  'auth/change-password/route.ts',
  'auth/logout-all/route.ts',
  'auth/me/route.ts',
  'campingplaetze/[id]/check-updates/route.ts',
  'campingplaetze/[id]/fotos/[fotoId]/route.ts',
  'campingplaetze/[id]/fotos/reorder/route.ts',
  'campingplaetze/[id]/fotos/route.ts',
  'campingplaetze/[id]/research-platzplan/route.ts',
  'campingplaetze/[id]/route.ts',
  'campingplaetze/fotos/[fotoId]/image/route.ts',
  'campingplaetze/research-preview/route.ts',
  'campingplaetze/route.ts',
  'checklisten/[id]/eintraege/[eintragId]/route.ts',
  'checklisten/[id]/eintraege/reorder/route.ts',
  'checklisten/[id]/eintraege/route.ts',
  'checklisten/[id]/kategorien/[kategorieId]/route.ts',
  'checklisten/[id]/kategorien/reorder/route.ts',
  'checklisten/[id]/kategorien/route.ts',
  'checklisten/[id]/reset/route.ts',
  'checklisten/[id]/route.ts',
  'checklisten/route.ts',
  'equipment-by-tags/route.ts',
  'equipment-items/replace/route.ts',
  'equipment-items/route.ts',
  'equipment/route.ts',
  'faelligkeit-vorlagen/[id]/route.ts',
  'faelligkeit-vorlagen/route.ts',
  'faelligkeiten/[id]/historie/[historieId]/route.ts',
  'faelligkeiten/[id]/historie/route.ts',
  'faelligkeiten/[id]/route.ts',
  'faelligkeiten/dashboard/route.ts',
  'faelligkeiten/equipment-ampel/route.ts',
  'faelligkeiten/equipment-links/route.ts',
  'faelligkeiten/route.ts',
  'faelligkeiten/transport-summary/route.ts',
  'feedback/mine/[id]/route.ts',
  'feedback/mine/route.ts',
  'feedback/roadmap/route.ts',
  'feedback/route.ts',
  'google-place-from-link/route.ts',
  'google-place-photos/route.ts',
  'integrations/calendar-token/route.ts',
  'integrations/preview/route.ts',
  'integrations/tokens/route.ts',
  'integrations/webhooks/route.ts',
  'mitreisende/[id]/berechtigungen/route.ts',
  'mitreisende/route.ts',
  'mitreisenden-gruppen/route.ts',
  'optimierungen/[id]/fotos/[fotoId]/route.ts',
  'optimierungen/[id]/fotos/route.ts',
  'optimierungen/[id]/route.ts',
  'optimierungen/fotos/[fotoId]/image/route.ts',
  'optimierungen/route.ts',
  'pack-status/entry-weight/route.ts',
  'pack-status/route.ts',
  'packing-alternatives/route.ts',
  'packing-alternatives/xor-ignore/route.ts',
  'packing-items/batch-delete/route.ts',
  'packing-items/batch-remove-mitreisender/route.ts',
  'packing-items/batch-set-mitreisender-anzahl/route.ts',
  'packing-items/batch-update/route.ts',
  'packing-items/batch/route.ts',
  'packing-items/confirm-vorgemerkt/route.ts',
  'packing-items/pauschal-gruppen/batch/route.ts',
  'packing-items/pauschal-gruppen/route.ts',
  'packing-items/remove-mitreisender/route.ts',
  'packing-items/restore-mitreisender/route.ts',
  'packing-items/restore/route.ts',
  'packing-items/route.ts',
  'packing-items/set-mitreisender-anzahl/route.ts',
  'packing-items/toggle-gruppe/route.ts',
  'packing-items/toggle-mitreisender-batch/route.ts',
  'packing-items/toggle-mitreisender/route.ts',
  'places-photo/route.ts',
  'places/nearby/route.ts',
  'profile/home-location/route.ts',
  'profile/push-settings/route.ts',
  'profile/reise-gps/route.ts',
  'push/notify/route.ts',
  'push/subscribe/route.ts',
  'rastplaetze/[id]/route.ts',
  'rastplaetze/route.ts',
  'suggestions/category/route.ts',
  'suggestions/packing-hints/route.ts',
  'suggestions/route.ts',
  'suggestions/temp-promote-prefill/route.ts',
  'tag-kategorien/route.ts',
  'tags/route.ts',
  'transport-vehicles/[id]/grundriss-image/route.ts',
  'transport-vehicles/festgewicht-manuell/route.ts',
  'transport-vehicles/festgewicht/route.ts',
  'transport-vehicles/katalog-apply-image/route.ts',
  'transport-vehicles/katalog-image-proxy/route.ts',
  'transport-vehicles/katalog-lookup/route.ts',
  'transport-vehicles/katalog-refresh/route.ts',
  'transport-vehicles/katalog/[id]/image/route.ts',
  'transport-vehicles/route.ts',
  'verbrauch-medien/[id]/ausruestung/route.ts',
  'verbrauch-medien/[id]/route.ts',
  'verbrauch-medien/ausruestung/route.ts',
  'verbrauch-medien/route.ts',
  'verbrauch-messungen/[id]/ereignisse/[ereignisId]/route.ts',
  'verbrauch-messungen/[id]/ereignisse/route.ts',
  'verbrauch-messungen/[id]/route.ts',
  'verbrauch-messungen/route.ts',
  'verbrauch/endstand-reminder/route.ts',
])

const HANDLER = /export\s+(?:async\s+function|const)\s+(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\b([^\n]*)/g

function routeFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name)
    if (statSync(full).isDirectory()) return routeFiles(full)
    return name === 'route.ts' ? [relative(API_DIR, full).split(sep).join('/')] : []
  })
}

/** true, wenn jeder exportierte Handler `export const X = withAuth…` ist */
function usesWithAuthOnly(file: string): boolean {
  const source = readFileSync(join(API_DIR, file), 'utf8')
  const handlers = [...source.matchAll(HANDLER)]
  return handlers.length > 0 && handlers.every((m) => /^\s*=\s*withAuth\b/.test(m[2] ?? ''))
}

const files = routeFiles(API_DIR)

describe('API-Routen nutzen withAuth (#346)', () => {
  it('neue oder geänderte Routen laufen über withAuth', () => {
    const offen = files.filter(
      (f) => !(f in AUSNAHMEN) && !NOCH_UMZUSTELLEN.has(f) && !usesWithAuthOnly(f)
    )
    expect(offen).toEqual([])
  })

  it('umgestellte Routen sind aus NOCH_UMZUSTELLEN entfernt', () => {
    const erledigt = files.filter((f) => NOCH_UMZUSTELLEN.has(f) && usesWithAuthOnly(f))
    expect(erledigt).toEqual([])
  })

  it('Listen verweisen nur auf vorhandene Routen', () => {
    const fehlend = [...Object.keys(AUSNAHMEN), ...NOCH_UMZUSTELLEN].filter((f) => !files.includes(f))
    expect(fehlend).toEqual([])
  })
})
