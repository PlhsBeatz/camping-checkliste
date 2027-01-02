/**
 * #414 Teil 2: Jede Fehlerantwort trägt einen Code, der Client übersetzt über ihn.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { API_ERROR_CODES } from '@/lib/api-error-codes'
import { anfrageFehlgeschlagenText, apiFehlerCodeText, apiFehlertext } from '@/lib/api-fehlertext'
import { nachrichten } from '@/lib/i18n/messages'

function routen(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const pfad = join(dir, name)
    if (statSync(pfad).isDirectory()) return routen(pfad)
    return name === 'route.ts' ? [pfad] : []
  })
}

describe('API-Fehlercodes (#414)', () => {
  it('keine Route antwortet mit Fehler ohne Code', () => {
    const ohneCode: string[] = []
    for (const datei of routen(join(process.cwd(), 'src/app/api'))) {
      const s = readFileSync(datei, 'utf8')
      // NextResponse.json({ [success: false,] error: … }) – Code fehlt
      for (const m of s.matchAll(/NextResponse\.json\(\s*\{([^}]*)/g)) {
        const kopf = m[1] ?? ''
        if (/\berror\s*:/.test(kopf) && !/\bcode\s*:/.test(kopf)) ohneCode.push(datei)
        if (/success:\s*false/.test(kopf) && !/\bcode\s*:/.test(kopf)) ohneCode.push(datei)
      }
    }
    expect([...new Set(ohneCode)]).toEqual([])
  })

  it('jeder Code hat eine Übersetzung', () => {
    const texte = nachrichten('de').apiFehler as Record<string, string>
    for (const code of API_ERROR_CODES) expect(texte[code], code).toBeTruthy()
  })

  it('fachliche Codes übersetzt der Client, allgemeine behalten den Servertext', () => {
    expect(apiFehlertext({ code: 'payload_too_large', error: 'Datei zu groß (max. 32 MB)' })).toBe(
      'Datei zu groß'
    )
    expect(apiFehlertext({ code: 'not_found', error: 'Campingplatz nicht gefunden' })).toBe(
      'Campingplatz nicht gefunden'
    )
    expect(apiFehlertext({ code: 'not_found' })).toBe(apiFehlerCodeText('not_found'))
    expect(apiFehlertext({ error: 'Alt-Antwort' })).toBe('Alt-Antwort')
    expect(apiFehlertext({ code: 'unbekannt' })).toBeUndefined()
    expect(apiFehlertext(null)).toBeUndefined()
    expect(anfrageFehlgeschlagenText(502)).toBe('Das hat nicht geklappt. Bitte noch einmal versuchen.')
  })
})
