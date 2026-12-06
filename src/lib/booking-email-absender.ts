/**
 * Absenderprüfung des Buchungsmail-Imports (#353).
 *
 * Erlaubt sind Einträge als volle Adresse (`buchung@platz.de`) oder als Domain (`@platz.de`,
 * trifft auch Subdomains). Geprüft werden Umschlag-Absender (`message.from`) und `From:`-Kopf:
 * Bei automatischer Weiterleitung (z. B. Gmail) steht im Umschlag das weiterleitende Postfach
 * (oft mit `+caf_…`-Zusatz), im Kopf der ursprüngliche Absender.
 *
 * Leere Liste: alle Absender erlaubt (Verhalten wie vor #353) – die Einstellungsseite weist darauf hin.
 * Bewusst ohne schwere Imports (läuft im E-Mail-Handler des Workers).
 */

import type { D1Database } from '@cloudflare/workers-types'
import { APP_EINSTELLUNG, getAppEinstellung } from '@/lib/db/app-einstellungen'

export const MAX_ERLAUBTE_ABSENDER = 100

/** Adresse aus `Name <a@b.de>` bzw. `a@b.de` – kleingeschrieben, `+zusatz` im lokalen Teil entfernt */
export function normalizeAbsenderAdresse(value: string | null | undefined): string | null {
  if (!value) return null
  const angle = value.match(/<([^<>\s]+@[^<>\s]+)>/)
  const raw = (angle?.[1] ?? value.match(/[^\s<>"',;]+@[^\s<>"',;]+/)?.[0] ?? '').trim().toLowerCase()
  const at = raw.lastIndexOf('@')
  if (at <= 0 || at === raw.length - 1) return null
  const local = raw.slice(0, at).split('+')[0]
  const domain = raw.slice(at + 1).replace(/\.$/, '')
  if (!local || !domain.includes('.')) return null
  return `${local}@${domain}`
}

/** Eintrag der Liste normalisieren: Adresse oder `@domain`; ungültig → null */
export function normalizeAbsenderEintrag(value: string): string | null {
  const v = value.trim().toLowerCase()
  if (!v) return null
  if (v.startsWith('@')) {
    const domain = v.slice(1).replace(/\.$/, '')
    return /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(domain) ? `@${domain}` : null
  }
  return normalizeAbsenderAdresse(v)
}

/** Freitext (eine Angabe pro Zeile, auch Komma/Semikolon) → bereinigte, eindeutige Liste */
export function parseAbsenderListe(text: string): { eintraege: string[]; ungueltig: string[] } {
  const eintraege: string[] = []
  const ungueltig: string[] = []
  for (const teil of text.split(/[\n,;]+/)) {
    const roh = teil.trim()
    if (!roh) continue
    const n = normalizeAbsenderEintrag(roh)
    if (n) {
      if (!eintraege.includes(n)) eintraege.push(n)
    } else {
      ungueltig.push(roh)
    }
  }
  return { eintraege, ungueltig }
}

function trifft(eintrag: string, adresse: string): boolean {
  if (!eintrag.startsWith('@')) return eintrag === adresse
  const domain = adresse.slice(adresse.lastIndexOf('@') + 1)
  const ziel = eintrag.slice(1)
  return domain === ziel || domain.endsWith(`.${ziel}`)
}

/** Mindestens eine der Absenderangaben steht auf der Liste (leere Liste: alles erlaubt) */
export function absenderErlaubt(liste: readonly string[], absender: Array<string | null | undefined>): boolean {
  if (liste.length === 0) return true
  const adressen = absender.map(normalizeAbsenderAdresse).filter((a): a is string => !!a)
  return adressen.some((a) => liste.some((e) => trifft(e, a)))
}

export async function ladeErlaubteAbsender(db: D1Database): Promise<string[]> {
  const wert = await getAppEinstellung<unknown>(db, APP_EINSTELLUNG.buchungsmailErlaubteAbsender)
  return Array.isArray(wert) ? wert.filter((x): x is string => typeof x === 'string') : []
}

/** Für Logs: nur die Domain, keine vollständige Adresse */
export function absenderDomain(value: string | null | undefined): string | null {
  const a = normalizeAbsenderAdresse(value)
  return a ? a.slice(a.lastIndexOf('@') + 1) : null
}
