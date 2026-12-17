import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * Altspalten aus 1.x (#403, Weg B): `users.role`, `users.mitreisender_id` und `mitreisende.user_id`
 * bleiben in der Datenbank stehen (Entfernen bräuchte einen riskanten Neuaufbau von `users` und
 * `mitreisende` mit vielen CASCADE-Kindern), haben aber keine Bedeutung mehr: Rolle und Mitreisender
 * je Team stehen in `mandant_mitglieder`. Gestrichen werden sie mit dem Basisschema (#356).
 *
 * Dieser Test verhindert, dass Code sie wieder liest oder schreibt.
 */
const MUSTER: Array<{ name: string; re: RegExp }> = [
  { name: 'users.role', re: /\b(?:users|u)\.role\b/ },
  { name: 'users.mitreisender_id', re: /\b(?:users|u)\.mitreisender_id\b/ },
  { name: 'mitreisende.user_id', re: /\b(?:mitreisende|m)\.user_id\b/ },
  { name: 'UPDATE users SET role/mitreisender_id', re: /UPDATE\s+users\s+SET[^;`'"]*\b(?:role|mitreisender_id)\s*=/i },
  { name: 'INSERT INTO users mit mitreisender_id', re: /INSERT\s+INTO\s+users\s*\([^)]*\bmitreisender_id\b/i },
  // role nur als fester Platzhalter in createUser (NOT NULL mit CHECK)
  { name: 'INSERT INTO users mit role', re: /INSERT\s+INTO\s+users\s*\([^)]*\brole\b(?![\s\S]*'standard'\))/i },
  { name: 'UPDATE mitreisende SET user_id', re: /UPDATE\s+mitreisende\s+SET[^;`'"]*\buser_id\s*=/i },
  { name: 'INSERT INTO mitreisende mit user_id', re: /INSERT\s+INTO\s+mitreisende\s*\([^)]*\buser_id\b/i },
]

/**
 * Anweisungen, die nur `users` bzw. nur `mitreisende` lesen (kein JOIN): dort sind auch Spalten ohne
 * Präfix oder mit beliebigem Alias eindeutig die Altspalten (`SELECT role FROM users`, `usr.role`).
 */
const NUR_TABELLE: Array<{ name: string; tabelle: RegExp; spalte: RegExp }> = [
  { name: 'role/mitreisender_id aus users', tabelle: /\bFROM\s+users\b/i, spalte: /(?<!\w)(?:\w+\.)?(?:role|mitreisender_id)\b/ },
  { name: 'user_id aus mitreisende', tabelle: /\bFROM\s+mitreisende\b(?!_)/i, spalte: /(?<!\w)(?:\w+\.)?user_id\b/ },
]

/** Bewusste Leser – nur Übernahme aus Backups von 1.x; alles außerhalb dieser Funktion wird geprüft */
const ERLAUBTE_FUNKTION: Record<string, string> = {
  'src/lib/db/mitgliedschaften.ts': 'export async function ergaenzeFehlendeMitgliedschaften',
}

function ohneErlaubteFunktion(rel: string, text: string): string {
  const start = ERLAUBTE_FUNKTION[rel]
  if (!start) return text
  const von = text.indexOf(start)
  if (von < 0) return text
  const bis = text.indexOf('\n}\n', von)
  return text.slice(0, von) + text.slice(bis < 0 ? text.length : bis)
}

function quellDateien(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const pfad = join(dir, name)
    if (statSync(pfad).isDirectory()) return name === '__tests__' ? [] : quellDateien(pfad)
    return /\.(ts|tsx)$/.test(name) ? [pfad] : []
  })
}

describe('Altspalten aus 1.x werden nicht mehr benutzt (#403)', () => {
  it('kein Code liest oder schreibt users.role, users.mitreisender_id oder mitreisende.user_id', () => {
    const funde: string[] = []
    for (const datei of [...quellDateien(join(process.cwd(), 'src')), join(process.cwd(), 'worker.ts')]) {
      const rel = relative(process.cwd(), datei).split(sep).join('/')
      const text = ohneErlaubteFunktion(rel, readFileSync(datei, 'utf8'))
      // Nur String-Literale mit SQL prüfen – `m.user_id` in JS-Objekten ist das API-Feld aus mandant_mitglieder
      for (const s of text.matchAll(/`[^`]*`|'[^'\n]*'|"[^"\n]*"/g)) {
        if (!/\b(SELECT|INSERT|UPDATE|DELETE|FROM|JOIN)\b/.test(s[0])) continue
        const ort = `${rel}:${text.slice(0, s.index).split('\n').length}`
        for (const { name, re } of MUSTER) {
          if (re.test(s[0])) funde.push(`${ort} (${name})`)
        }
        if (!/\bJOIN\b/i.test(s[0])) {
          for (const { name, tabelle, spalte } of NUR_TABELLE) {
            if (tabelle.test(s[0]) && spalte.test(s[0])) funde.push(`${ort} (${name})`)
          }
        }
      }
    }
    expect(funde).toEqual([])
  })
})
