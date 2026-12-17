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
 * Teams (#403, #409): Regeln und Zähler werden je Team gespeichert. Jedes Team hat eine eigene
 * Import-Adresse `buchung+<token>@…` (`buchungsmail-adresse.ts`); das Token bestimmt das Team, die
 * Absender werden nur gegen dessen Regeln geprüft. Mails an die alte Adresse ohne Token ordnet
 * `ermittleImportTeam` weiter über den Absender zu; ohne eindeutiges Team verworfen und im
 * Bestands-Team gezählt.
 */

import type { D1Database } from '@cloudflare/workers-types'
import { APP_EINSTELLUNG, getAppEinstellung } from '@/lib/db/app-einstellungen'
import {
  getAppEinstellungAlleTeams,
  listMitgliedKontenAlleTeams,
  type MitgliedKonto,
} from '@/lib/db/buchungsimport-empfang-alle-teams'
import { BESTAND_MANDANT_ID } from '@/lib/mandanten/bestand'
import { canImportBookingMail } from '@/lib/faehigkeiten'
import { teamZuBuchungsmailToken, tokenAusEmpfaenger } from '@/lib/buchungsmail-adresse'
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



/** Login-Adresse, wenn die Rolle im Team Buchungsmails schicken darf (Rolle je Team, #402) */
function kontoAbsender(u: MitgliedKonto): string | null {
  const role = normalizeUserRole(u.rolle)
  if (!role || !canImportBookingMail({ role })) return null
  return normalizeAbsenderAdresse(u.email)
}

/** Login-Adressen der Konten des Teams, die Buchungsmails schicken dürfen – immer erlaubt */
export async function ladeKontoAbsender(db: D1Database, mandantId: string): Promise<string[]> {
  const res = await db
    .prepare(
      'SELECT u.email, mm.rolle, mm.mandant_id FROM users u JOIN mandant_mitglieder mm ON mm.user_id = u.id WHERE mm.mandant_id = ?'
    )
    .bind(mandantId)
    .all<MitgliedKonto>()
  const adressen = new Set<string>()
  for (const u of res.results ?? []) {
    const a = kontoAbsender(u)
    if (a) adressen.add(a)
  }
  return [...adressen].sort()
}

/** Teams, deren Regeln auf einen der Absender passen */
function passendeTeams(
  regeln: Array<{ mandantId: string; regel: string }>,
  absender: Array<string | null | undefined>
): Set<string> {
  const teams = new Set<string>()
  for (const r of regeln) {
    if (absenderErlaubt([r.regel], absender)) teams.add(r.mandantId)
  }
  return teams
}

/**
 * Team einer Buchungsmail aus dem Absender (E-Mail-Empfang ohne Team, #403). Konto-Adressen
 * (Inhaber/Admins) gehen vor den eingetragenen Absendern; passen mehrere Teams gleich gut,
 * ist die Mail nicht eindeutig → `null`, ebenso ohne passende Regel. Das gilt auch für Konten, die
 * in zwei Teams Inhaber/Admin sind – bis zur eigenen Adresse je Team (Plan §6.3). Zwei Abfragen.
 */
export async function ermittleImportTeam(
  db: D1Database,
  absender: Array<string | null | undefined>
): Promise<string | null> {
  const [konten, listen] = await Promise.all([
    listMitgliedKontenAlleTeams(db),
    getAppEinstellungAlleTeams<unknown>(db, APP_EINSTELLUNG.buchungsmailErlaubteAbsender),
  ])
  const kontoRegeln: Array<{ mandantId: string; regel: string }> = []
  for (const u of konten) {
    const a = kontoAbsender(u)
    if (a) kontoRegeln.push({ mandantId: u.mandant_id, regel: a })
  }
  const listenRegeln = listen.flatMap(({ mandantId, wert }) =>
    alsAbsenderListe(wert).map((regel) => ({ mandantId, regel }))
  )
  for (const regeln of [kontoRegeln, listenRegeln]) {
    const teams = passendeTeams(regeln, absender)
    if (teams.size === 1) return [...teams][0]!
    if (teams.size > 1) return null
  }
  return null
}

export type BuchungsmailZuordnung =
  | { ok: true; mandantId: string }
  /** `zaehlenIn`: Team, dessen Zähler verworfener Mails erhöht wird (unbekanntes Token: keins) */
  | { ok: false; grund: 'token_unbekannt' | 'absender_unbekannt'; zaehlenIn: string | null }

/**
 * Team einer eingehenden Buchungsmail (#409): mit Token in der Empfängeradresse das Team des Tokens
 * (Absender nur gegen dessen Regeln), sonst wie bisher über den Absender.
 */
export async function ordneBuchungsmailZu(
  db: D1Database,
  empfaenger: string | null | undefined,
  absender: Array<string | null | undefined>
): Promise<BuchungsmailZuordnung> {
  const token = tokenAusEmpfaenger(empfaenger)
  if (token) {
    const mandantId = await teamZuBuchungsmailToken(db, token)
    if (!mandantId) return { ok: false, grund: 'token_unbekannt', zaehlenIn: null }
    const [konten, liste] = await Promise.all([ladeKontoAbsender(db, mandantId), ladeErlaubteAbsender(db, mandantId)])
    return absenderErlaubt([...konten, ...liste], absender)
      ? { ok: true, mandantId }
      : { ok: false, grund: 'absender_unbekannt', zaehlenIn: mandantId }
  }
  const mandantId = await ermittleImportTeam(db, absender)
  return mandantId
    ? { ok: true, mandantId }
    : { ok: false, grund: 'absender_unbekannt', zaehlenIn: BESTAND_MANDANT_ID }
}

export interface VerworfeneBuchungsmails {
  anzahl: number
  zuletztAm: string
  zuletztDomain: string | null
}

/**
 * Verworfene Mail zählen – ein UPSERT, damit die Einstellungsseite fehlende Regeln zeigt. Mit Token
 * im Team der Adresse, sonst (alte Adresse, kein Team ermittelbar) im Bestands-Team (siehe Kopfkommentar).
 */
export async function zaehleVerworfeneBuchungsmail(
  db: D1Database,
  domain: string | null,
  mandantId: string = BESTAND_MANDANT_ID
): Promise<void> {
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
    .bind(mandantId, APP_EINSTELLUNG.buchungsmailVerworfen, new Date().toISOString(), domain)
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
