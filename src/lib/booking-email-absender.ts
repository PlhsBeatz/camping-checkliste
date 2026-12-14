/**
 * Absenderprüfung des Buchungsmail-Imports (#353).
 *
 * Immer erlaubt sind die Login-Adressen der Konten mit der Fähigkeit `canImportBookingMail`
 * (in 2.0.0: je Mandant). Zusätzlich erlaubt die Liste in den Einstellungen weitere Absender –
 * als volle Adresse (`buchung@platz.de`) oder Domain (`@platz.de`, trifft auch Subdomains).
 *
 * Geprüft werden Umschlag-Absender (`message.from`) und `From:`-Kopf: Bei automatischer
 * Weiterleitung (z. B. Gmail) steht im Umschlag das weiterleitende Postfach (oft mit
 * `+caf_…`-Zusatz, der ignoriert wird), im Kopf der ursprüngliche Absender.
 *
 * Bewusst ohne schwere Imports (läuft im E-Mail-Handler des Workers).
 *
 * Teams (#403): Regeln und Zähler werden je Team gespeichert. Der E-Mail-Empfang kennt sein Team
 * noch nicht (eine Adresse für alle, Token je Team folgt mit dem Buchungsimport-Schritt) und prüft
 * deshalb gegen die Regeln aller Teams; verworfene Mails zählt er bis dahin im Bestands-Team.
 */

import type { D1Database } from '@cloudflare/workers-types'
import { APP_EINSTELLUNG, getAppEinstellung } from '@/lib/db/app-einstellungen'
import { getAppEinstellungAlleTeams } from '@/lib/db/app-einstellungen-alle-teams'
import { BESTAND_MANDANT_ID } from '@/lib/mandanten/bestand'
import { canImportBookingMail } from '@/lib/faehigkeiten'
import { normalizeUserRole } from '@/lib/mandanten/legacy-rollen'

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

/** Mindestens eine der Absenderangaben passt auf eine Regel (keine Regeln: nichts erlaubt) */
export function absenderErlaubt(regeln: readonly string[], absender: Array<string | null | undefined>): boolean {
  if (regeln.length === 0) return false
  const adressen = absender.map(normalizeAbsenderAdresse).filter((a): a is string => !!a)
  return adressen.some((a) => regeln.some((e) => trifft(e, a)))
}

function alsAbsenderListe(wert: unknown): string[] {
  return Array.isArray(wert) ? wert.filter((x): x is string => typeof x === 'string') : []
}

/** Zusätzlich eingetragene Absender aus den Einstellungen des Teams */
export async function ladeErlaubteAbsender(db: D1Database, mandantId: string): Promise<string[]> {
  return alsAbsenderListe(
    await getAppEinstellung<unknown>(db, mandantId, APP_EINSTELLUNG.buchungsmailErlaubteAbsender)
  )
}

/** Zusätzlich eingetragene Absender aller Teams – nur für den E-Mail-Empfang ohne Team */
async function ladeErlaubteAbsenderAlleTeams(db: D1Database): Promise<string[]> {
  const listen = await getAppEinstellungAlleTeams<unknown>(db, APP_EINSTELLUNG.buchungsmailErlaubteAbsender)
  return [...new Set(listen.flatMap(alsAbsenderListe))]
}

/**
 * Login-Adressen der Konten, die Buchungsmails schicken dürfen – immer erlaubt.
 * Mit `mandantId` die des Teams (Einstellungsseite), mit `null` die aller Teams (E-Mail-Empfang, #403).
 */
export async function ladeKontoAbsender(db: D1Database, mandantId: string | null): Promise<string[]> {
  // Rolle je Team (#402)
  const res = await (mandantId
    ? db
        .prepare(
          'SELECT u.email, mm.rolle FROM users u JOIN mandant_mitglieder mm ON mm.user_id = u.id WHERE mm.mandant_id = ?'
        )
        .bind(mandantId)
    : db.prepare(
        'SELECT u.email, mm.rolle FROM users u JOIN mandant_mitglieder mm ON mm.user_id = u.id WHERE mm.mandant_id IS NOT NULL'
      )
  ).all<{ email: string; rolle: string }>()
  const adressen: string[] = []
  for (const u of res.results ?? []) {
    const role = normalizeUserRole(u.rolle)
    if (!role || !canImportBookingMail({ role })) continue
    const a = normalizeAbsenderAdresse(u.email)
    if (a && !adressen.includes(a)) adressen.push(a)
  }
  return adressen.sort()
}

/** Alle Regeln für die Prüfung im E-Mail-Empfang: Konto-Adressen + Listen aller Teams */
export async function ladeAbsenderRegelnAlleTeams(db: D1Database): Promise<string[]> {
  const [konten, liste] = await Promise.all([ladeKontoAbsender(db, null), ladeErlaubteAbsenderAlleTeams(db)])
  return [...konten, ...liste]
}

export interface VerworfeneBuchungsmails {
  anzahl: number
  zuletztAm: string
  zuletztDomain: string | null
}

/**
 * Verworfene Mail zählen – ein UPSERT, damit die Einstellungsseite fehlende Regeln zeigt.
 * Ohne Team-Zuordnung im Empfang vorerst im Bestands-Team (#403, siehe Kopfkommentar).
 */
export async function zaehleVerworfeneBuchungsmail(db: D1Database, domain: string | null): Promise<void> {
  await db
    .prepare(
      `INSERT INTO app_einstellungen (mandant_id, schluessel, wert)
       VALUES (?, ?, json_object('anzahl', 1, 'zuletztAm', ?, 'zuletztDomain', ?))
       ON CONFLICT (mandant_id, schluessel) DO UPDATE SET
         wert = json_set(
           wert,
           '$.anzahl', COALESCE(json_extract(wert, '$.anzahl'), 0) + 1,
           '$.zuletztAm', json_extract(excluded.wert, '$.zuletztAm'),
           '$.zuletztDomain', json_extract(excluded.wert, '$.zuletztDomain')
         ),
         updated_at = datetime('now')`
    )
    .bind(BESTAND_MANDANT_ID, APP_EINSTELLUNG.buchungsmailVerworfen, new Date().toISOString(), domain)
    .run()
}

export async function ladeVerworfeneBuchungsmails(
  db: D1Database,
  mandantId: string
): Promise<VerworfeneBuchungsmails | null> {
  const wert = await getAppEinstellung<Partial<VerworfeneBuchungsmails>>(
    db,
    mandantId,
    APP_EINSTELLUNG.buchungsmailVerworfen
  )
  if (!wert || typeof wert.anzahl !== 'number' || wert.anzahl <= 0) return null
  return { anzahl: wert.anzahl, zuletztAm: String(wert.zuletztAm ?? ''), zuletztDomain: wert.zuletztDomain ?? null }
}

/** Für Logs: nur die Domain, keine vollständige Adresse */
export function absenderDomain(value: string | null | undefined): string | null {
  const a = normalizeAbsenderAdresse(value)
  return a ? a.slice(a.lastIndexOf('@') + 1) : null
}
