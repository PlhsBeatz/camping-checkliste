#!/usr/bin/env node
// Nach dem Deploy (deploy.yml): Antwortet die neue Version unter der echten Adresse, inkl. Datenbank?
//
// Fragt /api/health?check=db ab, bis die Build-ID des deployten Commits zurückkommt – so zählt eine
// Antwort der vorherigen Version nicht als Erfolg. Der neue Stand ist nicht sofort überall aktiv,
// daher mehrere Versuche.
//
// Env: APP_URL, GITHUB_SHA. Lokal: APP_URL=… GITHUB_SHA=… node scripts/release/health-check.mjs

import { fail, info, summary, warn } from './lib.mjs'

/**
 * Bewertet eine Antwort.
 * @param {{ status: number, challenge?: boolean, body: { ok?: boolean, db?: boolean, build?: string } | null }} antwort
 * @param {string} build erwartete Build-ID (7 Zeichen)
 * @returns {{ ergebnis: 'ok' | 'warten' | 'blockiert', grund: string }}
 */
export function bewerteHealth({ status, challenge = false, body }, build) {
  if (challenge) return { ergebnis: 'blockiert', grund: 'Cloudflare verlangt eine Browser-Prüfung' }
  if (status !== 200) {
    return { ergebnis: 'warten', grund: body?.db === false ? `HTTP ${status}, Datenbank nicht erreichbar` : `HTTP ${status}` }
  }
  if (!body?.ok || !body.db) return { ergebnis: 'warten', grund: 'unerwartete Antwort' }
  if (body.build !== build) return { ergebnis: 'warten', grund: `noch Build ${body.build || 'unbekannt'} aktiv` }
  return { ergebnis: 'ok', grund: `Build ${build} antwortet, Datenbank erreichbar` }
}

async function frageAb(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(10_000), headers: { 'cache-control': 'no-cache' } })
  return {
    status: res.status,
    challenge: res.headers.get('cf-mitigated') === 'challenge',
    body: await res.json().catch(() => null),
  }
}

async function main() {
  const { APP_URL, GITHUB_SHA } = process.env
  if (!APP_URL || !GITHUB_SHA) fail('APP_URL und GITHUB_SHA müssen gesetzt sein.')
  const url = new URL('/api/health?check=db', APP_URL).href
  const build = GITHUB_SHA.slice(0, 7)
  const versuche = Number(process.env.HEALTH_VERSUCHE || 12)
  const pauseMs = Number(process.env.HEALTH_PAUSE_MS || 10_000)

  let grund = ''
  for (let i = 1; i <= versuche; i++) {
    let bewertung
    try {
      bewertung = bewerteHealth(await frageAb(url), build)
    } catch (e) {
      bewertung = { ergebnis: 'warten', grund: `nicht erreichbar (${e.cause?.code || e.message})` }
    }
    grund = bewertung.grund
    info(`Versuch ${i}/${versuche}: ${grund}`)

    if (bewertung.ergebnis === 'ok') {
      summary(`\n**Health-Check:** ✅ ${grund}`)
      return
    }
    if (bewertung.ergebnis === 'blockiert') {
      // Sagt nichts über die App aus – das Release daran nicht scheitern lassen
      warn(`Health-Check nicht möglich: ${grund}. Bitte die App von Hand prüfen.`)
      summary(`\n**Health-Check:** ⚠️ nicht möglich – ${grund}`)
      return
    }
    if (i < versuche) await new Promise((r) => setTimeout(r, pauseMs))
  }

  summary(`\n**Health-Check:** ❌ ${grund}`)
  fail(`Der neue Stand ist deployt, antwortet aber nicht wie erwartet: ${grund}. Kein Tag, kein Release.`)
}

// Nur als CLI ausführen, nicht beim Import durch den Test
if (process.argv[1]?.replace(/\\/g, '/').endsWith('scripts/release/health-check.mjs')) {
  await main()
}
