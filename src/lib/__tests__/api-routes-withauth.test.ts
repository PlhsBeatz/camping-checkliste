import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { describe, expect, it } from 'vitest'
import { API_ROUTES_OHNE_WITHAUTH } from '@/lib/api-routes-ohne-withauth'

/**
 * Wächter für #346: Jede API-Route läuft über `withAuth` aus `src/lib/api-handler.ts`, damit Auth,
 * Rollen, Body-/Query-Prüfung und Fehlerbehandlung an einer Stelle liegen (Voraussetzung für die
 * Mandantentrennung in 2.0.0).
 *
 * Einzige Ausnahmen: `API_ROUTES_OHNE_WITHAUTH` (mit Begründung, in `src/lib/api-routes-ohne-withauth.ts`).
 */
const API_DIR = join(process.cwd(), 'src', 'app', 'api')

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
const ausnahmen = Object.keys(API_ROUTES_OHNE_WITHAUTH)

describe('API-Routen nutzen withAuth (#346)', () => {
  it('jede Route läuft über withAuth, außer den begründeten Ausnahmen', () => {
    const offen = files.filter((f) => !ausnahmen.includes(f) && !usesWithAuthOnly(f))
    expect(offen).toEqual([])
  })

  it('Ausnahmen, die inzwischen withAuth nutzen, werden aus der Liste entfernt', () => {
    expect(ausnahmen.filter((f) => files.includes(f) && usesWithAuthOnly(f))).toEqual([])
  })

  it('Ausnahmeliste verweist nur auf vorhandene Routen', () => {
    expect(ausnahmen.filter((f) => !files.includes(f))).toEqual([])
  })
})
