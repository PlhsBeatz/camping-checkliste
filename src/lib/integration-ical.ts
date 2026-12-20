import { resolveLocale, type Locale } from '@/i18n/config'
import { teamSprache } from '@/lib/db/sprache'
import type { D1Database } from '@cloudflare/workers-types'
import { getCampingStaysForVacations } from '@/lib/db/campingplaetze'
import { getVacations } from '@/lib/db/vacations'
import {
  ICAL_FEED_META,
  icalFeedTexte,
  buildVacationsIcs,
  icalFeedKey,
  type IcalFeedKey,
  type IcalView,
} from '@/lib/ical-vacations'

/*
 * Kalender je Team (#403): Feeds enthalten nur Urlaube des Teams. Der Cache-Schlüssel ist bis zur
 * Umstellung des Integrations-Moduls noch `feed_key` allein; die Zeile trägt das Team, gelesen wird
 * nur der Stand des eigenen Teams (sonst neu bauen) – nie der eines anderen.
 */

export async function getCachedIcalBody(
  db: D1Database,
  mandantId: string,
  feedKey: IcalFeedKey
): Promise<string | null> {
  try {
    const row = await db
      .prepare('SELECT body FROM integration_ical_cache WHERE feed_key = ? AND mandant_id = ?')
      .bind(feedKey, mandantId)
      .first<{ body: string }>()
    const body = row?.body?.trim()
    return body ? body : null
  } catch (error) {
    console.warn('getCachedIcalBody failed:', error)
    return null
  }
}

async function upsertIcalBody(
  db: D1Database,
  mandantId: string,
  feedKey: IcalFeedKey,
  body: string
): Promise<void> {
  await db
    .prepare(
      `INSERT INTO integration_ical_cache (feed_key, mandant_id, body, updated_at)
       VALUES (?, ?, ?, datetime('now'))
       ON CONFLICT(mandant_id, feed_key) DO UPDATE SET
         body = excluded.body,
         updated_at = excluded.updated_at`
    )
    .bind(feedKey, mandantId, body)
    .run()
}

/** Baut alle vier Feeds; ersetzt je Key nur bei Erfolg den last-good Stand. */
export async function refreshAllIcalCaches(
  db: D1Database,
  mandantId: string,
  locale?: Locale
): Promise<{ ok: number; failed: number }> {
  let ok = 0
  let failed = 0
  try {
    const sprache = locale ?? (await teamSprache(db, mandantId))
    const vacations = await getVacations(db, mandantId)
    const staysByVacationId = await getCampingStaysForVacations(
      db, mandantId,
      vacations.map((v) => v.id)
    )

    for (const meta of ICAL_FEED_META) {
      try {
        const body = buildVacationsIcs({
          vacations,
          staysByVacationId,
          view: meta.view,
          includeDeparture: meta.includeDeparture,
          calendarName: icalFeedTexte(meta.feedKey, sprache).calendarName,
          locale: sprache,
        })
        await upsertIcalBody(db, mandantId, meta.feedKey, body)
        ok++
      } catch (error) {
        failed++
        console.warn(`refreshAllIcalCaches: feed ${meta.feedKey} failed, keeping previous:`, error)
      }
    }
  } catch (error) {
    failed += ICAL_FEED_META.length - ok
    console.warn('refreshAllIcalCaches failed, keeping previous caches:', error)
  }
  return { ok, failed }
}

/** Cron: Feeds aller Teams nacheinander auffrischen */
export async function refreshAllIcalCachesAlleTeams(
  db: D1Database
): Promise<{ ok: number; failed: number }> {
  const teams = await db
    .prepare('SELECT id, sprache FROM mandanten ORDER BY id')
    .all<{ id: string; sprache: string | null }>()
  let ok = 0
  let failed = 0
  for (const t of teams.results ?? []) {
    const r = await refreshAllIcalCaches(db, t.id, resolveLocale({ tenantLocale: t.sprache }))
    ok += r.ok
    failed += r.failed
  }
  return { ok, failed }
}

/** Für Mutation-Hooks: Fehler schlucken, Vacation-Request nicht gefährden. */
export async function refreshAllIcalCachesSafe(
  db: D1Database,
  mandantId: string,
  context = 'ical-refresh'
): Promise<void> {
  try {
    await refreshAllIcalCaches(db, mandantId)
  } catch (error) {
    console.warn(`${context}:`, error)
  }
}

/**
 * Liefert den ICS-Body für view/includeDeparture.
 * Nutzt Cache; bei leerem Cache einmalig bauen und speichern (Fallback).
 */
export async function getOrBuildIcalBody(
  db: D1Database,
  mandantId: string,
  view: IcalView,
  includeDeparture: boolean
): Promise<string> {
  const feedKey = icalFeedKey(view, includeDeparture)
  const cached = await getCachedIcalBody(db, mandantId, feedKey)
  if (cached) return cached

  const sprache = await teamSprache(db, mandantId)
  const vacations = await getVacations(db, mandantId)
  const staysByVacationId = await getCampingStaysForVacations(
    db, mandantId,
    vacations.map((v) => v.id)
  )
  const body = buildVacationsIcs({
    vacations,
    staysByVacationId,
    view,
    includeDeparture,
    calendarName: icalFeedTexte(feedKey, sprache).calendarName,
    locale: sprache,
  })
  try {
    await upsertIcalBody(db, mandantId, feedKey, body)
  } catch (error) {
    console.warn('getOrBuildIcalBody: cache write failed:', error)
  }
  return body
}
