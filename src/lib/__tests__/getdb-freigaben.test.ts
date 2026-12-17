import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { GETDB_FREIGABEN } from '../../../eslint/getdb-freigaben.mjs'
import { API_ROUTES_OHNE_WITHAUTH } from '@/lib/api-routes-ohne-withauth'

/**
 * Freigabeliste der ESLint-Regel „getDB nur an freigegebenen Stellen“ (#404) bleibt knapp:
 * jede Datei existiert, nutzt getDB wirklich, und Routen stehen auch in der withAuth-Ausnahmeliste.
 */
describe('getDB-Freigaben (#404)', () => {
  const dateien = Object.keys(GETDB_FREIGABEN as Record<string, string>)

  it('jede freigegebene Datei existiert und ruft getDB auf', () => {
    const veraltet = dateien.filter((d) => {
      const pfad = join(process.cwd(), d)
      return !existsSync(pfad) || !/\bgetDB\b/.test(readFileSync(pfad, 'utf8'))
    })
    expect(veraltet).toEqual([])
  })

  it('freigegebene Routen laufen bewusst ohne withAuth', () => {
    const routen = dateien
      .filter((d) => d.startsWith('src/app/api/'))
      .map((d) => d.slice('src/app/api/'.length))
      .filter((r) => !(r in API_ROUTES_OHNE_WITHAUTH))
    expect(routen).toEqual([])
  })
})
