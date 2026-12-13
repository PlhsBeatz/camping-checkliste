/**
 * Packlisten-Einträge je Mitreisendem (Abhaken, Vormerken, Wiederherstellen)
 *
 * Mandantenfähig (#403): Jede Funktion bekommt das aktive Team (`mandantId`). Der Eintrag wird
 * zuerst im Team gesucht (`packEintragArt`); fremde oder unbekannte Einträge ergeben `false`.
 * Alle weiteren Anweisungen filtern zusätzlich nach `mandant_id`, neue Zuordnungen erhalten das
 * Team des geprüften Eintrags.
 */

import type { D1Database } from '@cloudflare/workers-types'
import type { PackingItemGruppe, PackingItemMitreisender, PauschalGruppenModus } from './types'

export type PackEintragArt = 'normal' | 'temporaer'

/** Art eines Packlisten-Eintrags im Team; `null` = unbekannt oder anderes Team. Eine Abfrage. */
export async function packEintragArt(
  db: D1Database,
  mandantId: string,
  packlistenEintragId: string
): Promise<PackEintragArt | null> {
  const row = await db
    .prepare(
      `SELECT 'normal' AS art FROM packlisten_eintraege WHERE id = ? AND mandant_id = ?
       UNION ALL
       SELECT 'temporaer' AS art FROM packlisten_eintraege_temporaer WHERE id = ? AND mandant_id = ?
       LIMIT 1`
    )
    .bind(packlistenEintragId, mandantId, packlistenEintragId, mandantId)
    .first<{ art: PackEintragArt }>()
  return row?.art ?? null
}

/** True, wenn der Eintrag des Teams in packlisten_eintraege_temporaer liegt (Mitreisende dann in *_mitreisende_temporaer). */
export async function isTemporaryPackingEintrag(
  db: D1Database,
  mandantId: string,
  packlistenEintragId: string
): Promise<boolean> {
  return (await packEintragArt(db, mandantId, packlistenEintragId)) === 'temporaer'
}

function mitTabelle(art: PackEintragArt): string {
  return art === 'temporaer' ? 'packlisten_eintrag_mitreisende_temporaer' : 'packlisten_eintrag_mitreisende'
}

/**
 * Abhaken eines Packlisten-Eintrags für einen bestimmten Mitreisenden
 */
export async function togglePackingItemForMitreisender(
  db: D1Database,
  mandantId: string,
  packlistenEintragId: string,
  mitreisenderId: string,
  gepackt: boolean,
  /**
   * Optionale pro-Person-Anzahl (z.B. aus einer Mengenregel berechnet).
   * Nur beim INSERT relevant – bei bestehenden Zuordnungen wird die Menge
   * nicht überschrieben (Gepackt-Toggle soll kein Override durchführen).
   */
  anzahl?: number | null,
): Promise<boolean> {
  try {
    const art = await packEintragArt(db, mandantId, packlistenEintragId)
    if (!art) return false
    const mitTable = mitTabelle(art)

    const existing = await db
      .prepare(
        `SELECT gepackt FROM ${mitTable} WHERE packlisten_eintrag_id = ? AND mitreisender_id = ? AND mandant_id = ?`
      )
      .bind(packlistenEintragId, mitreisenderId, mandantId)
      .first<{ gepackt: number }>()

    if (existing) {
      await db
        .prepare(
          `UPDATE ${mitTable} SET gepackt = ?, gepackt_vorgemerkt = 0
           WHERE packlisten_eintrag_id = ? AND mitreisender_id = ? AND mandant_id = ?`
        )
        .bind(gepackt ? 1 : 0, packlistenEintragId, mitreisenderId, mandantId)
        .run()
    } else if (art === 'temporaer') {
      await db
        .prepare(
          `INSERT INTO ${mitTable} (packlisten_eintrag_id, mitreisender_id, gepackt, mandant_id) VALUES (?, ?, ?, ?)`
        )
        .bind(packlistenEintragId, mitreisenderId, gepackt ? 1 : 0, mandantId)
        .run()
    } else {
      await db
        .prepare(
          `INSERT INTO ${mitTable} (packlisten_eintrag_id, mitreisender_id, gepackt, anzahl, mandant_id) VALUES (?, ?, ?, ?, ?)`
        )
        .bind(packlistenEintragId, mitreisenderId, gepackt ? 1 : 0, anzahl ?? null, mandantId)
        .run()
    }
    return true
  } catch (error) {
    console.error('Error toggling packing item for mitreisender:', error)
    return false
  }
}

/**
 * Vorgemerkt setzen statt gepackt (für Kinder mit gepackt_erfordert_elternkontrolle)
 */
export async function togglePackingItemVorgemerktForMitreisender(
  db: D1Database,
  mandantId: string,
  packlistenEintragId: string,
  mitreisenderId: string,
  vorgemerkt: boolean
): Promise<boolean> {
  try {
    const art = await packEintragArt(db, mandantId, packlistenEintragId)
    if (!art) return false
    const mitTable = mitTabelle(art)

    const existing = await db
      .prepare(
        `SELECT gepackt, gepackt_vorgemerkt FROM ${mitTable}
         WHERE packlisten_eintrag_id = ? AND mitreisender_id = ? AND mandant_id = ?`
      )
      .bind(packlistenEintragId, mitreisenderId, mandantId)
      .first<{ gepackt: number; gepackt_vorgemerkt: number }>()

    if (existing) {
      await db
        .prepare(
          `UPDATE ${mitTable} SET gepackt_vorgemerkt = ?
           WHERE packlisten_eintrag_id = ? AND mitreisender_id = ? AND mandant_id = ?`
        )
        .bind(vorgemerkt ? 1 : 0, packlistenEintragId, mitreisenderId, mandantId)
        .run()
    } else {
      await db
        .prepare(
          `INSERT INTO ${mitTable} (packlisten_eintrag_id, mitreisender_id, gepackt, gepackt_vorgemerkt, mandant_id)
           VALUES (?, ?, 0, ?, ?)`
        )
        .bind(packlistenEintragId, mitreisenderId, vorgemerkt ? 1 : 0, mandantId)
        .run()
    }
    return true
  } catch (error) {
    console.error('Error toggling vorgemerkt for mitreisender:', error)
    return false
  }
}

/**
 * Vorgemerkte Einträge bestätigen (Admin setzt gepackt=1, vorgemerkt=0)
 */
export async function confirmVorgemerktPauschal(
  db: D1Database,
  mandantId: string,
  packlistenEintragId: string
): Promise<boolean> {
  try {
    const r = await db
      .prepare(
        `UPDATE packlisten_eintraege
         SET gepackt = 1, gepackt_vorgemerkt = 0, gepackt_vorgemerkt_durch = NULL, updated_at = datetime('now')
         WHERE id = ? AND mandant_id = ? AND gepackt_vorgemerkt = 1`
      )
      .bind(packlistenEintragId, mandantId)
      .run()
    return (r.meta?.changes ?? 0) > 0
  } catch (error) {
    console.error('Error confirming vorgemerkt pauschal:', error)
    return false
  }
}

export async function confirmVorgemerktForMitreisender(
  db: D1Database,
  mandantId: string,
  packlistenEintragId: string,
  mitreisenderId: string
): Promise<boolean> {
  try {
    const art = await packEintragArt(db, mandantId, packlistenEintragId)
    if (!art) return false
    const r = await db
      .prepare(
        `UPDATE ${mitTabelle(art)} SET gepackt = 1, gepackt_vorgemerkt = 0
         WHERE packlisten_eintrag_id = ? AND mitreisender_id = ? AND mandant_id = ? AND gepackt_vorgemerkt = 1`
      )
      .bind(packlistenEintragId, mitreisenderId, mandantId)
      .run()
    return (r.meta?.changes ?? 0) > 0
  } catch (error) {
    console.error('Error confirming vorgemerkt for mitreisender:', error)
    return false
  }
}

/**
 * Anzahl und optional Transport eines Mitreisenden für einen Packlisten-Eintrag setzen
 */
export async function setMitreisenderAnzahl(
  db: D1Database,
  mandantId: string,
  packingItemId: string,
  mitreisenderId: string,
  anzahl: number,
  transportId?: string | null
): Promise<boolean> {
  try {
    const art = await packEintragArt(db, mandantId, packingItemId)
    if (!art) return false
    const mitTable = mitTabelle(art)

    const r =
      transportId !== undefined
        ? await db
            .prepare(
              `UPDATE ${mitTable} SET anzahl = ?, transport_id = ?
               WHERE packlisten_eintrag_id = ? AND mitreisender_id = ? AND mandant_id = ?`
            )
            .bind(anzahl, transportId || null, packingItemId, mitreisenderId, mandantId)
            .run()
        : await db
            .prepare(
              `UPDATE ${mitTable} SET anzahl = ?
               WHERE packlisten_eintrag_id = ? AND mitreisender_id = ? AND mandant_id = ?`
            )
            .bind(anzahl, packingItemId, mitreisenderId, mandantId)
            .run()
    // Ohne bestehende Zuordnung nichts anlegen (wie bisher)
    return (r.meta?.changes ?? 0) > 0
  } catch (error) {
    console.error('Error setting mitreisender anzahl:', error)
    return false
  }
}

/**
 * Packlisteneintrag nach Löschen-Rückgängig vollständig wiederherstellen (gleiche ID inkl. Haushaltszuordnung).
 * Nur in eine Packliste des Teams; der Eintrag erbt das Team der Packliste.
 */
export async function restorePackingItemFromSnapshot(
  db: D1Database,
  mandantId: string,
  packlisteId: string,
  snapshot: {
    id: string
    is_temporaer?: boolean
    gegenstand_id?: string
    was?: string
    kategorie_id?: string
    anzahl: number
    gepackt?: boolean
    gepackt_vorgemerkt?: boolean
    gepackt_vorgemerkt_durch?: string | null
    bemerkung?: string | null
    transport_id?: string | null
    einzelgewicht?: number
    einzelgewicht_override?: number | null
    pauschal_gruppen_modus?: PauschalGruppenModus
    verantwortliche_gruppe_id?: string | null
    mitreisende?: PackingItemMitreisender[]
    gruppen?: PackingItemGruppe[]
  }
): Promise<boolean> {
  try {
    if (await packEintragArt(db, mandantId, snapshot.id)) return true

    const modus = snapshot.pauschal_gruppen_modus ?? 'einmal'
    const gepackt = snapshot.gepackt ? 1 : 0
    const gepacktVorgemerkt = snapshot.gepackt_vorgemerkt ? 1 : 0

    let eingefuegt = 0
    if (snapshot.is_temporaer) {
      const was = (snapshot.was ?? '').trim()
      const kategorieId = snapshot.kategorie_id?.trim()
      if (!was || !kategorieId) return false

      const r = await db
        .prepare(
          `INSERT INTO packlisten_eintraege_temporaer
           (id, packliste_id, was, kategorie_id, anzahl, gepackt, gepackt_vorgemerkt, gepackt_vorgemerkt_durch,
            bemerkung, transport_id, einzelgewicht, pauschal_gruppen_modus, verantwortliche_gruppe_id, mandant_id)
           SELECT ?, p.id, ?, k.id, ?, ?, ?, ?, ?, ?, ?, ?, ?, p.mandant_id
           FROM packlisten p JOIN kategorien k ON k.id = ? AND k.mandant_id = p.mandant_id
           WHERE p.id = ? AND p.mandant_id = ?`
        )
        .bind(
          snapshot.id,
          was,
          snapshot.anzahl,
          gepackt,
          gepacktVorgemerkt,
          snapshot.gepackt_vorgemerkt_durch ?? null,
          snapshot.bemerkung ?? null,
          snapshot.transport_id ?? null,
          snapshot.einzelgewicht ?? null,
          modus,
          snapshot.verantwortliche_gruppe_id ?? null,
          kategorieId,
          packlisteId,
          mandantId
        )
        .run()
      eingefuegt = r.meta?.changes ?? 0
    } else {
      if (!snapshot.gegenstand_id) return false

      const r = await db
        .prepare(
          `INSERT INTO packlisten_eintraege
           (id, packliste_id, gegenstand_id, anzahl, gepackt, gepackt_vorgemerkt, gepackt_vorgemerkt_durch,
            bemerkung, transport_id, einzelgewicht_override, pauschal_gruppen_modus, verantwortliche_gruppe_id, mandant_id)
           SELECT ?, p.id, a.id, ?, ?, ?, ?, ?, ?, ?, ?, ?, p.mandant_id
           FROM packlisten p JOIN ausruestungsgegenstaende a ON a.id = ? AND a.mandant_id = p.mandant_id
           WHERE p.id = ? AND p.mandant_id = ?`
        )
        .bind(
          snapshot.id,
          snapshot.anzahl,
          gepackt,
          gepacktVorgemerkt,
          snapshot.gepackt_vorgemerkt_durch ?? null,
          snapshot.bemerkung ?? null,
          snapshot.transport_id ?? null,
          snapshot.einzelgewicht_override ?? null,
          modus,
          snapshot.verantwortliche_gruppe_id ?? null,
          snapshot.gegenstand_id,
          packlisteId,
          mandantId
        )
        .run()
      eingefuegt = r.meta?.changes ?? 0
    }
    // Packliste unbekannt oder in einem anderen Team
    if (eingefuegt === 0) return false

    for (const m of snapshot.mitreisende ?? []) {
      await restoreMitreisenderOnPackingItem(db, mandantId, snapshot.id, m)
    }

    if (
      (modus === 'pro_gruppe' || modus === 'ausgewaehlte_gruppen') &&
      (snapshot.gruppen?.length ?? 0) > 0
    ) {
      const pegTable = snapshot.is_temporaer
        ? 'packlisten_eintrag_gruppen_temporaer'
        : 'packlisten_eintrag_gruppen'
      for (const g of snapshot.gruppen ?? []) {
        await db
          .prepare(
            `INSERT OR IGNORE INTO ${pegTable}
             (id, packlisten_eintrag_id, gruppe_id, gepackt, gepackt_vorgemerkt, gepackt_vorgemerkt_durch, anzahl, mandant_id)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .bind(
            g.id || crypto.randomUUID(),
            snapshot.id,
            g.gruppe_id,
            g.gepackt ? 1 : 0,
            g.gepackt_vorgemerkt ? 1 : 0,
            g.gepackt_vorgemerkt_durch ?? null,
            g.anzahl ?? 1,
            mandantId
          )
          .run()
      }
    }

    return true
  } catch (error) {
    console.error('Error restoring packing item from snapshot:', error)
    return false
  }
}

/**
 * Mitreisenden-Zuordnung nach Löschen wiederherstellen (Rückgängig).
 */
export async function restoreMitreisenderOnPackingItem(
  db: D1Database,
  mandantId: string,
  packingItemId: string,
  mitreisender: {
    mitreisender_id: string
    gepackt?: boolean
    gepackt_vorgemerkt?: boolean
    anzahl?: number | null
    transport_id?: string | null
    einzelgewicht_override?: number | null
  }
): Promise<boolean> {
  try {
    const art = await packEintragArt(db, mandantId, packingItemId)
    if (!art) return false
    await db
      .prepare(
        `INSERT OR IGNORE INTO ${mitTabelle(art)}
         (packlisten_eintrag_id, mitreisender_id, gepackt, gepackt_vorgemerkt, anzahl, transport_id, einzelgewicht_override, mandant_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        packingItemId,
        mitreisender.mitreisender_id,
        mitreisender.gepackt ? 1 : 0,
        mitreisender.gepackt_vorgemerkt ? 1 : 0,
        mitreisender.anzahl ?? null,
        mitreisender.transport_id ?? null,
        mitreisender.einzelgewicht_override ?? null,
        mandantId
      )
      .run()
    return true
  } catch (error) {
    console.error('Error restoring mitreisender on packing item:', error)
    return false
  }
}

/**
 * Mitreisenden von einem Packlisten-Eintrag entfernen.
 * Wenn es der letzte Mitreisende ist, wird der gesamte Eintrag gelöscht.
 */
export async function removeMitreisenderFromPackingItem(
  db: D1Database,
  mandantId: string,
  packingItemId: string,
  mitreisenderId: string
): Promise<boolean> {
  try {
    const art = await packEintragArt(db, mandantId, packingItemId)
    if (!art) return false
    const mitTable = mitTabelle(art)
    const eintragTable = art === 'temporaer' ? 'packlisten_eintraege_temporaer' : 'packlisten_eintraege'

    await db
      .prepare(`DELETE FROM ${mitTable} WHERE packlisten_eintrag_id = ? AND mitreisender_id = ? AND mandant_id = ?`)
      .bind(packingItemId, mitreisenderId, mandantId)
      .run()

    const remaining = await db
      .prepare(`SELECT 1 AS ok FROM ${mitTable} WHERE packlisten_eintrag_id = ? AND mandant_id = ? LIMIT 1`)
      .bind(packingItemId, mandantId)
      .first()

    // Keine Mitreisenden mehr: den gesamten Packlisteneintrag entfernen
    if (!remaining) {
      await db
        .prepare(`DELETE FROM ${eintragTable} WHERE id = ? AND mandant_id = ?`)
        .bind(packingItemId, mandantId)
        .run()
    }
    return true
  } catch (error) {
    console.error('Error removing mitreisender from packing item:', error)
    return false
  }
}
