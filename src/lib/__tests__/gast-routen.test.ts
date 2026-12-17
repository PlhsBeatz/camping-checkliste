import { globSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

/**
 * Gastrolle (#406): Gäste dürfen nur Routen mit `gast: true` in `withAuth` aufrufen. Diese Liste
 * ist die bewusste Freigabe – jede neue Gast-Route muss hier ergänzt (und begründet) werden.
 * Voraussetzung jeder Urlaubs-/Packlisten-Route: eigene Prüfung über `requireUrlaubZugriff`.
 */
const GAST_ROUTEN = [
  // Eigenes Konto (Push folgt mit dem Push-Teil von #406)
  'GET /api/app/releases',
  'GET /api/feedback/mine',
  'GET /api/feedback/mine/[id]',
  'GET /api/feedback/roadmap',
  'POST /api/auth/logout-all',
  'POST /api/feedback',
  // Anzeige der Packliste (Struktur des Gastgebers, nur lesend)
  'GET /api/categories',
  'GET /api/main-categories',
  'GET /api/tag-kategorien',
  'GET /api/tags',
  // Urlaube mit Teilnahme und ihre Packliste (requireUrlaubZugriff bzw. sichtbareUrlaube)
  'DELETE /api/packing-alternatives/xor-ignore',
  'DELETE /api/packing-items',
  'DELETE /api/packing-items/remove-mitreisender',
  'GET /api/mitreisende',
  'GET /api/pack-status',
  'GET /api/packing-alternatives/xor-ignore',
  'GET /api/packing-items',
  'GET /api/vacations',
  'GET /api/vacations/[id]',
  'GET /api/vacations/campingplaetze',
  'GET /api/vacations/stays/[id]/emails',
  'GET /api/vacations/transports',
  'PATCH /api/packing-items/batch-update',
  'POST /api/packing-alternatives/xor-ignore',
  'POST /api/packing-items',
  'POST /api/packing-items/batch',
  'POST /api/packing-items/batch-delete',
  'POST /api/packing-items/batch-remove-mitreisender',
  'POST /api/packing-items/batch-set-mitreisender-anzahl',
  'POST /api/packing-items/confirm-vorgemerkt',
  'POST /api/packing-items/pauschal-gruppen/batch',
  'POST /api/packing-items/restore',
  'POST /api/packing-items/restore-mitreisender',
  'PUT /api/packing-items',
  'PUT /api/packing-items/pauschal-gruppen',
  'PUT /api/packing-items/set-mitreisender-anzahl',
  'PUT /api/packing-items/toggle-gruppe',
  'PUT /api/packing-items/toggle-mitreisender',
  'PUT /api/packing-items/toggle-mitreisender-batch',
].sort()

function gastRouten(): string[] {
  const routen: string[] = []
  for (const datei of globSync('src/app/api/**/route.ts')) {
    const text = readFileSync(datei, 'utf8')
    for (const m of text.matchAll(/\{\s*route:\s*'([A-Z]+ [^']+)'[^{}]*\}/g)) {
      if (/\bgast:\s*true\b/.test(m[0])) routen.push(m[1]!)
    }
  }
  return routen.sort()
}

describe('Gast-Routen (#406)', () => {
  it('nur die freigegebenen Routen tragen gast: true', () => {
    expect(gastRouten()).toEqual(GAST_ROUTEN)
  })

  it('Urlaubs- und Packlisten-Routen für Gäste prüfen den Urlaubszugriff', () => {
    const ohnePruefung = globSync('src/app/api/{vacations,packing-items,packing-alternatives,pack-status}/**/route.ts')
      .filter((d) => /gast:\s*true/.test(readFileSync(d, 'utf8')))
      .filter((d) => !/requireUrlaubZugriff|resolveUrlaubZugriff|sichtbareUrlaube/.test(readFileSync(d, 'utf8')))
    expect(ohnePruefung).toEqual([])
  })
})
