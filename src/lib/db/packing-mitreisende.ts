/**
 * Packlisten-Einträge je Mitreisendem (Abhaken, Vormerken, Wiederherstellen)
 */

import type { D1Database } from '@cloudflare/workers-types'
import type { PackingItemGruppe, PackingItemMitreisender, PauschalGruppenModus } from './types'

/** True, wenn der Packlisten-Eintrag in packlisten_eintraege_temporaer liegt (Mitreisende dann in *_mitreisende_temporaer). */
export async function isTemporaryPackingEintrag(db: D1Database, packlistenEintragId: string): Promise<boolean> {
  const row = await db
    .prepare('SELECT 1 FROM packlisten_eintraege_temporaer WHERE id = ? LIMIT 1')
    .bind(packlistenEintragId)
    .first()
  return row != null
}

/**
 * Abhaken eines Packlisten-Eintrags für einen bestimmten Mitreisenden
 */
export async function togglePackingItemForMitreisender(
  db: D1Database,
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
    const temp = await isTemporaryPackingEintrag(db, packlistenEintragId)
    const mitTable = temp ? 'packlisten_eintrag_mitreisende_temporaer' : 'packlisten_eintrag_mitreisende'

    const existing = await db
      .prepare(`SELECT gepackt FROM ${mitTable} WHERE packlisten_eintrag_id = ? AND mitreisender_id = ?`)
      .bind(packlistenEintragId, mitreisenderId)
      .first<{ gepackt: number }>()

    if (existing) {
      await db
        .prepare(
          `UPDATE ${mitTable} SET gepackt = ?, gepackt_vorgemerkt = ? WHERE packlisten_eintrag_id = ? AND mitreisender_id = ?`
        )
        .bind(gepackt ? 1 : 0, gepackt ? 0 : 0, packlistenEintragId, mitreisenderId)
        .run()
    } else if (temp) {
      await db
        .prepare(`INSERT INTO ${mitTable} (packlisten_eintrag_id, mitreisender_id, gepackt) VALUES (?, ?, ?)`)
        .bind(packlistenEintragId, mitreisenderId, gepackt ? 1 : 0)
        .run()
    } else {
      await db
        .prepare(`INSERT INTO ${mitTable} (packlisten_eintrag_id, mitreisender_id, gepackt, anzahl) VALUES (?, ?, ?, ?)`)
        .bind(packlistenEintragId, mitreisenderId, gepackt ? 1 : 0, anzahl ?? null)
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
  packlistenEintragId: string,
  mitreisenderId: string,
  vorgemerkt: boolean
): Promise<boolean> {
  try {
    const temp = await isTemporaryPackingEintrag(db, packlistenEintragId)
    const mitTable = temp ? 'packlisten_eintrag_mitreisende_temporaer' : 'packlisten_eintrag_mitreisende'

    const existing = await db
      .prepare(`SELECT gepackt, gepackt_vorgemerkt FROM ${mitTable} WHERE packlisten_eintrag_id = ? AND mitreisender_id = ?`)
      .bind(packlistenEintragId, mitreisenderId)
      .first<{ gepackt: number; gepackt_vorgemerkt: number }>()

    if (existing) {
      await db
        .prepare(`UPDATE ${mitTable} SET gepackt_vorgemerkt = ? WHERE packlisten_eintrag_id = ? AND mitreisender_id = ?`)
        .bind(vorgemerkt ? 1 : 0, packlistenEintragId, mitreisenderId)
        .run()
    } else {
      await db
        .prepare(
          `INSERT INTO ${mitTable} (packlisten_eintrag_id, mitreisender_id, gepackt, gepackt_vorgemerkt) VALUES (?, ?, 0, ?)`
        )
        .bind(packlistenEintragId, mitreisenderId, vorgemerkt ? 1 : 0)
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
export async function confirmVorgemerktPauschal(db: D1Database, packlistenEintragId: string): Promise<boolean> {
  try {
    const r = await db
      .prepare('UPDATE packlisten_eintraege SET gepackt = 1, gepackt_vorgemerkt = 0, gepackt_vorgemerkt_durch = NULL, updated_at = datetime(\'now\') WHERE id = ? AND gepackt_vorgemerkt = 1')
      .bind(packlistenEintragId)
      .run()
    return (r.meta?.changes ?? 0) > 0
  } catch (error) {
    console.error('Error confirming vorgemerkt pauschal:', error)
    return false
  }
}

export async function confirmVorgemerktForMitreisender(
  db: D1Database,
  packlistenEintragId: string,
  mitreisenderId: string
): Promise<boolean> {
  try {
    const temp = await isTemporaryPackingEintrag(db, packlistenEintragId)
    const mitTable = temp ? 'packlisten_eintrag_mitreisende_temporaer' : 'packlisten_eintrag_mitreisende'
    const r = await db
      .prepare(
        `UPDATE ${mitTable} SET gepackt = 1, gepackt_vorgemerkt = 0 WHERE packlisten_eintrag_id = ? AND mitreisender_id = ? AND gepackt_vorgemerkt = 1`
      )
      .bind(packlistenEintragId, mitreisenderId)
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
  packingItemId: string,
  mitreisenderId: string,
  anzahl: number,
  transportId?: string | null
): Promise<boolean> {
  try {
    const temp = await isTemporaryPackingEintrag(db, packingItemId)
    const mitTable = temp ? 'packlisten_eintrag_mitreisende_temporaer' : 'packlisten_eintrag_mitreisende'

    const existing = await db
      .prepare(`SELECT 1 FROM ${mitTable} WHERE packlisten_eintrag_id = ? AND mitreisender_id = ?`)
      .bind(packingItemId, mitreisenderId)
      .first()

    if (!existing) return false

    if (transportId !== undefined) {
      await db
        .prepare(`UPDATE ${mitTable} SET anzahl = ?, transport_id = ? WHERE packlisten_eintrag_id = ? AND mitreisender_id = ?`)
        .bind(anzahl, transportId || null, packingItemId, mitreisenderId)
        .run()
    } else {
      await db
        .prepare(`UPDATE ${mitTable} SET anzahl = ? WHERE packlisten_eintrag_id = ? AND mitreisender_id = ?`)
        .bind(anzahl, packingItemId, mitreisenderId)
        .run()
    }
    return true
  } catch (error) {
    console.error('Error setting mitreisender anzahl:', error)
    return false
  }
}

/**
 * Packlisteneintrag nach Löschen-Rückgängig vollständig wiederherstellen (gleiche ID inkl. Haushaltszuordnung).
 */
export async function restorePackingItemFromSnapshot(
  db: D1Database,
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
    const existing = await db
      .prepare(
        `SELECT 1 AS ok FROM packlisten_eintraege WHERE id = ?
         UNION ALL
         SELECT 1 FROM packlisten_eintraege_temporaer WHERE id = ? LIMIT 1`
      )
      .bind(snapshot.id, snapshot.id)
      .first()
    if (existing) return true

    const modus = snapshot.pauschal_gruppen_modus ?? 'einmal'
    const gepackt = snapshot.gepackt ? 1 : 0
    const gepacktVorgemerkt = snapshot.gepackt_vorgemerkt ? 1 : 0

    if (snapshot.is_temporaer) {
      const was = (snapshot.was ?? '').trim()
      const kategorieId = snapshot.kategorie_id?.trim()
      if (!was || !kategorieId) return false

      await db
        .prepare(
          `INSERT INTO packlisten_eintraege_temporaer
           (id, packliste_id, was, kategorie_id, anzahl, gepackt, gepackt_vorgemerkt, gepackt_vorgemerkt_durch,
            bemerkung, transport_id, einzelgewicht, pauschal_gruppen_modus, verantwortliche_gruppe_id)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          snapshot.id,
          packlisteId,
          was,
          kategorieId,
          snapshot.anzahl,
          gepackt,
          gepacktVorgemerkt,
          snapshot.gepackt_vorgemerkt_durch ?? null,
          snapshot.bemerkung ?? null,
          snapshot.transport_id ?? null,
          snapshot.einzelgewicht ?? null,
          modus,
          snapshot.verantwortliche_gruppe_id ?? null
        )
        .run()
    } else {
      if (!snapshot.gegenstand_id) return false

      await db
        .prepare(
          `INSERT INTO packlisten_eintraege
           (id, packliste_id, gegenstand_id, anzahl, gepackt, gepackt_vorgemerkt, gepackt_vorgemerkt_durch,
            bemerkung, transport_id, einzelgewicht_override, pauschal_gruppen_modus, verantwortliche_gruppe_id)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          snapshot.id,
          packlisteId,
          snapshot.gegenstand_id,
          snapshot.anzahl,
          gepackt,
          gepacktVorgemerkt,
          snapshot.gepackt_vorgemerkt_durch ?? null,
          snapshot.bemerkung ?? null,
          snapshot.transport_id ?? null,
          snapshot.einzelgewicht_override ?? null,
          modus,
          snapshot.verantwortliche_gruppe_id ?? null
        )
        .run()
    }

    for (const m of snapshot.mitreisende ?? []) {
      await restoreMitreisenderOnPackingItem(db, snapshot.id, m)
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
             (id, packlisten_eintrag_id, gruppe_id, gepackt, gepackt_vorgemerkt, gepackt_vorgemerkt_durch, anzahl)
             VALUES (?, ?, ?, ?, ?, ?, ?)`
          )
          .bind(
            g.id || crypto.randomUUID(),
            snapshot.id,
            g.gruppe_id,
            g.gepackt ? 1 : 0,
            g.gepackt_vorgemerkt ? 1 : 0,
            g.gepackt_vorgemerkt_durch ?? null,
            g.anzahl ?? 1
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
    const isTemp = await isTemporaryPackingEintrag(db, packingItemId)
    if (isTemp) {
      await db
        .prepare(
          `INSERT OR IGNORE INTO packlisten_eintrag_mitreisende_temporaer
           (packlisten_eintrag_id, mitreisender_id, gepackt, gepackt_vorgemerkt, anzahl, transport_id, einzelgewicht_override)
           VALUES (?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          packingItemId,
          mitreisender.mitreisender_id,
          mitreisender.gepackt ? 1 : 0,
          mitreisender.gepackt_vorgemerkt ? 1 : 0,
          mitreisender.anzahl ?? null,
          mitreisender.transport_id ?? null,
          mitreisender.einzelgewicht_override ?? null
        )
        .run()
    } else {
      await db
        .prepare(
          `INSERT OR IGNORE INTO packlisten_eintrag_mitreisende
           (packlisten_eintrag_id, mitreisender_id, gepackt, gepackt_vorgemerkt, anzahl, transport_id, einzelgewicht_override)
           VALUES (?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          packingItemId,
          mitreisender.mitreisender_id,
          mitreisender.gepackt ? 1 : 0,
          mitreisender.gepackt_vorgemerkt ? 1 : 0,
          mitreisender.anzahl ?? null,
          mitreisender.transport_id ?? null,
          mitreisender.einzelgewicht_override ?? null
        )
        .run()
    }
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
  packingItemId: string,
  mitreisenderId: string
): Promise<boolean> {
  try {
    // Normaler Eintrag: Zuordnung aus packlisten_eintrag_mitreisende entfernen
    await db
      .prepare('DELETE FROM packlisten_eintrag_mitreisende WHERE packlisten_eintrag_id = ? AND mitreisender_id = ?')
      .bind(packingItemId, mitreisenderId)
      .run()

    // Temporärer Eintrag: Zuordnung aus packlisten_eintrag_mitreisende_temporaer entfernen
    await db
      .prepare(
        'DELETE FROM packlisten_eintrag_mitreisende_temporaer WHERE packlisten_eintrag_id = ? AND mitreisender_id = ?'
      )
      .bind(packingItemId, mitreisenderId)
      .run()

    const remainingNormal = await db
      .prepare('SELECT 1 FROM packlisten_eintrag_mitreisende WHERE packlisten_eintrag_id = ? LIMIT 1')
      .bind(packingItemId)
      .first()

    const remainingTemp = await db
      .prepare('SELECT 1 FROM packlisten_eintrag_mitreisende_temporaer WHERE packlisten_eintrag_id = ? LIMIT 1')
      .bind(packingItemId)
      .first()

    // Wenn keine Mitreisenden mehr übrig sind (weder normal noch temporär),
    // den gesamten Packlisteneintrag entfernen (egal ob normal oder temporär).
    if (!remainingNormal && !remainingTemp) {
      await db.prepare('DELETE FROM packlisten_eintraege WHERE id = ?').bind(packingItemId).run()
      await db.prepare('DELETE FROM packlisten_eintraege_temporaer WHERE id = ?').bind(packingItemId).run()
    }
    return true
  } catch (error) {
    console.error('Error removing mitreisender from packing item:', error)
    return false
  }
}
