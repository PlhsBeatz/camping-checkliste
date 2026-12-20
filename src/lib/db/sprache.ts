/**
 * Sprache von Push-Empfängern (#414): Nutzer → Team → Standard, eine Abfrage je Versandlauf.
 */
import type { D1Database } from '@cloudflare/workers-types'
import { DEFAULT_LOCALE, resolveLocale, type Locale } from '@/i18n/config'

/** Sprache je Nutzer im Team; unbekannte Nutzer bekommen die Sprache des Teams bzw. den Standard */
export async function empfaengerSprachen(
  db: D1Database,
  mandantId: string,
  userIds: readonly string[]
): Promise<Map<string, Locale>> {
  const ids = [...new Set(userIds)]
  const ergebnis = new Map<string, Locale>()
  if (ids.length === 0) return ergebnis
  const platzhalter = ids.map(() => '?').join(', ')
  const rows = await db
    .prepare(
      `SELECT u.id AS user_id, u.sprache AS user_sprache, m.sprache AS team_sprache
       FROM mandanten m
       LEFT JOIN users u ON u.id IN (${platzhalter})
       WHERE m.id = ?`
    )
    .bind(...ids, mandantId)
    .all<{ user_id: string | null; user_sprache: string | null; team_sprache: string | null }>()
  const zeilen = rows.results ?? []
  const teamSprache = zeilen[0]?.team_sprache ?? null
  for (const z of zeilen) {
    if (z.user_id) ergebnis.set(z.user_id, resolveLocale({ userLocale: z.user_sprache, tenantLocale: z.team_sprache }))
  }
  for (const id of ids) {
    if (!ergebnis.has(id)) ergebnis.set(id, teamSprache ? resolveLocale({ tenantLocale: teamSprache }) : DEFAULT_LOCALE)
  }
  return ergebnis
}

/** Empfänger nach Sprache gruppieren – so wird je Sprache nur ein Text gebaut */
export async function empfaengerNachSprache(
  db: D1Database,
  mandantId: string,
  userIds: readonly string[]
): Promise<Array<{ locale: Locale; userIds: string[] }>> {
  const sprachen = await empfaengerSprachen(db, mandantId, userIds)
  const gruppen = new Map<Locale, string[]>()
  for (const id of new Set(userIds)) {
    const locale = sprachen.get(id) ?? DEFAULT_LOCALE
    gruppen.set(locale, [...(gruppen.get(locale) ?? []), id])
  }
  return [...gruppen].map(([locale, ids]) => ({ locale, userIds: ids }))
}

/** Sprache eines einzelnen Nutzers ohne Team-Bezug (z. B. Feedback): Nutzer → zuletzt genutztes Team → Standard */
export async function nutzerSprache(db: D1Database, userId: string): Promise<Locale> {
  const row = await db
    .prepare(
      `SELECT u.sprache AS user_sprache, m.sprache AS team_sprache
       FROM users u LEFT JOIN mandanten m ON m.id = u.letzter_mandant_id
       WHERE u.id = ?`
    )
    .bind(userId)
    .first<{ user_sprache: string | null; team_sprache: string | null }>()
  return resolveLocale({ userLocale: row?.user_sprache, tenantLocale: row?.team_sprache })
}

/** Sprache eines Teams (für Team-weite Texte wie den iCal-Feed) */
export async function teamSprache(db: D1Database, mandantId: string): Promise<Locale> {
  const row = await db.prepare(`SELECT sprache FROM mandanten WHERE id = ?`).bind(mandantId).first<{ sprache: string | null }>()
  return resolveLocale({ tenantLocale: row?.sprache })
}
