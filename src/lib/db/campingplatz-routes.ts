/**
 * Routen-Cache für Campingplätze
 */

import type { D1Database } from '@cloudflare/workers-types'
import type { CampingplatzRouteCacheEntry, CampingplatzSegmentRouteCacheEntry } from './types'

// Routen-Cache
export async function getRouteForUserAndCampingplatz(
  db: D1Database,
  userId: string,
  campingplatzId: string
): Promise<CampingplatzRouteCacheEntry | null> {
  try {
    const row = await db
      .prepare(
        'SELECT * FROM campingplatz_routen_cache WHERE user_id = ? AND campingplatz_id = ?'
      )
      .bind(userId, campingplatzId)
      .first<CampingplatzRouteCacheEntry>()
    return row || null
  } catch (error) {
    console.error('Error fetching route cache entry:', error)
    return null
  }
}

const ROUTE_CACHE_IN_CHUNK = 80

/** Alle Routen-Einträge für einen User und die gegebenen Campingplatz-IDs (D1 IN-Limit beachten). */
export async function getRoutesForUserAndCampingplatzIds(
  db: D1Database,
  userId: string,
  campingplatzIds: string[]
): Promise<Map<string, CampingplatzRouteCacheEntry>> {
  const out = new Map<string, CampingplatzRouteCacheEntry>()
  if (campingplatzIds.length === 0) return out
  try {
    for (let i = 0; i < campingplatzIds.length; i += ROUTE_CACHE_IN_CHUNK) {
      const chunk = campingplatzIds.slice(i, i + ROUTE_CACHE_IN_CHUNK)
      const placeholders = chunk.map(() => '?').join(',')
      const result = await db
        .prepare(
          `SELECT * FROM campingplatz_routen_cache WHERE user_id = ? AND campingplatz_id IN (${placeholders})`
        )
        .bind(userId, ...chunk)
        .all<CampingplatzRouteCacheEntry>()
      for (const row of result.results || []) {
        out.set(row.campingplatz_id, row)
      }
    }
    return out
  } catch (error) {
    console.error('Error bulk-fetching route cache:', error)
    return out
  }
}

export async function setRouteForUserAndCampingplatz(
  db: D1Database,
  entry: CampingplatzRouteCacheEntry
): Promise<boolean> {
  try {
    await db
      .prepare(
        `INSERT INTO campingplatz_routen_cache 
           (user_id, campingplatz_id, distance_km, duration_min, provider, encoded_polyline, return_encoded_polyline, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'))
         ON CONFLICT(user_id, campingplatz_id) DO UPDATE SET
           distance_km = excluded.distance_km,
           duration_min = excluded.duration_min,
           provider = excluded.provider,
           encoded_polyline = excluded.encoded_polyline,
           return_encoded_polyline = excluded.return_encoded_polyline,
           updated_at = datetime('now')`
      )
      .bind(
        entry.user_id,
        entry.campingplatz_id,
        entry.distance_km,
        entry.duration_min,
        entry.provider,
        entry.encoded_polyline ?? null,
        entry.return_encoded_polyline ?? null
      )
      .run()
    return true
  } catch (error) {
    console.error('Error setting route cache entry:', error)
    return false
  }
}

export async function deleteRoutesForUser(
  db: D1Database,
  userId: string
): Promise<boolean> {
  try {
    await db
      .prepare('DELETE FROM campingplatz_routen_cache WHERE user_id = ?')
      .bind(userId)
      .run()
    return true
  } catch (error) {
    console.error('Error deleting route cache entries for user:', error)
    return false
  }
}

export async function deleteRoutesForCampingplatz(
  db: D1Database,
  campingplatzId: string
): Promise<boolean> {
  try {
    await db
      .prepare('DELETE FROM campingplatz_routen_cache WHERE campingplatz_id = ?')
      .bind(campingplatzId)
      .run()
    return true
  } catch (error) {
    console.error('Error deleting route cache entries for campingplatz:', error)
    return false
  }
}

// Segment-Routen-Cache (Campingplatz -> Campingplatz)
export async function getSegmentRoute(
  db: D1Database,
  fromCampingplatzId: string,
  toCampingplatzId: string
): Promise<CampingplatzSegmentRouteCacheEntry | null> {
  try {
    const row = await db
      .prepare(
        'SELECT * FROM campingplatz_segment_routen_cache WHERE from_campingplatz_id = ? AND to_campingplatz_id = ?'
      )
      .bind(fromCampingplatzId, toCampingplatzId)
      .first<CampingplatzSegmentRouteCacheEntry>()
    return row || null
  } catch (error) {
    console.error('Error fetching segment route cache entry:', error)
    return null
  }
}

export async function setSegmentRoute(
  db: D1Database,
  entry: CampingplatzSegmentRouteCacheEntry
): Promise<boolean> {
  try {
    await db
      .prepare(
        `INSERT INTO campingplatz_segment_routen_cache
           (from_campingplatz_id, to_campingplatz_id, distance_km, duration_min, provider, encoded_polyline, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, datetime('now'))
         ON CONFLICT(from_campingplatz_id, to_campingplatz_id) DO UPDATE SET
           distance_km = excluded.distance_km,
           duration_min = excluded.duration_min,
           provider = excluded.provider,
           encoded_polyline = excluded.encoded_polyline,
           updated_at = datetime('now')`
      )
      .bind(
        entry.from_campingplatz_id,
        entry.to_campingplatz_id,
        entry.distance_km,
        entry.duration_min,
        entry.provider,
        entry.encoded_polyline ?? null
      )
      .run()
    return true
  } catch (error) {
    console.error('Error setting segment route cache entry:', error)
    return false
  }
}
