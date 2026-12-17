/**
 * Import-Adresse je Team (#409, Plan §6.3): `buchung+<token>@<domain>`.
 *
 * Cloudflare Email Routing leitet mit eingeschalteter Subadressierung `buchung+…@` an dieselbe Regel
 * wie `buchung@`. Das Token bestimmt das Team; Absender werden dann nur gegen die Regeln dieses
 * Teams geprüft. Ohne Token (alte Adresse) ordnet der Empfang weiter über den Absender zu.
 *
 * Bewusst ohne schwere Imports (läuft im E-Mail-Handler des Workers).
 */
import type { D1Database } from '@cloudflare/workers-types'

/** Kleinbuchstaben und Ziffern ohne leicht verwechselbare Zeichen (0/o, 1/l) */
const ALPHABET = 'abcdefghijkmnpqrstuvwxyz23456789'
export const TOKEN_LAENGE = 12
const TOKEN_MUSTER = /^[a-z0-9]{8,32}$/

export function neuesBuchungsmailToken(): string {
  const bytes = new Uint8Array(TOKEN_LAENGE)
  crypto.getRandomValues(bytes)
  return Array.from(bytes, (b) => ALPHABET[b % ALPHABET.length]).join('')
}

/** Token aus `buchung+<token>@domain` (Groß-/Kleinschreibung egal); sonst null */
export function tokenAusEmpfaenger(empfaenger: string | null | undefined): string | null {
  if (!empfaenger) return null
  const adresse = (empfaenger.match(/<([^<>\s]+@[^<>\s]+)>/)?.[1] ?? empfaenger).trim().toLowerCase()
  const at = adresse.lastIndexOf('@')
  if (at <= 0) return null
  const lokal = adresse.slice(0, at)
  const plus = lokal.indexOf('+')
  if (plus < 0) return null
  const token = lokal.slice(plus + 1)
  return TOKEN_MUSTER.test(token) ? token : null
}

/** `buchung@domain` + Token → `buchung+<token>@domain`; ungültige Basis → null */
export function buchungsmailAdresse(basis: string | null | undefined, token: string): string | null {
  const b = basis?.trim().toLowerCase()
  if (!b) return null
  const at = b.lastIndexOf('@')
  if (at <= 0 || at === b.length - 1) return null
  const lokal = b.slice(0, at).split('+')[0]
  return `${lokal}+${token}@${b.slice(at + 1)}`
}

/** Token des Teams; fehlt es, wird es angelegt (bei gleichzeitigem Anlegen gewinnt das erste) */
export async function ladeOderErzeugeBuchungsmailToken(db: D1Database, mandantId: string): Promise<string | null> {
  const lesen = () =>
    db.prepare('SELECT buchungsmail_token AS t FROM mandanten WHERE id = ?').bind(mandantId).first<{ t: string | null }>()
  const row = await lesen()
  if (!row) return null
  if (row.t) return row.t
  await db
    .prepare('UPDATE mandanten SET buchungsmail_token = ? WHERE id = ? AND buchungsmail_token IS NULL')
    .bind(neuesBuchungsmailToken(), mandantId)
    .run()
  return (await lesen())?.t ?? null
}

/** Neues Token – die bisherige Adresse nimmt danach keine Mails mehr an */
export async function erneuereBuchungsmailToken(db: D1Database, mandantId: string): Promise<string> {
  const token = neuesBuchungsmailToken()
  await db.prepare('UPDATE mandanten SET buchungsmail_token = ? WHERE id = ?').bind(token, mandantId).run()
  return token
}

/** Aktives Team zum Token; unbekannt oder Team gesperrt → null */
export async function teamZuBuchungsmailToken(db: D1Database, token: string): Promise<string | null> {
  const row = await db
    .prepare(`SELECT id FROM mandanten WHERE buchungsmail_token = ? AND status = 'aktiv'`)
    .bind(token)
    .first<{ id: string }>()
  return row?.id ?? null
}
