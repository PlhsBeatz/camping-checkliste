/**
 * Erwartetes Team eines Clients (#405).
 *
 * Der Client schickt bei API-Aufrufen das Team mit, zu dem seine Offline-Daten (Query-Cache, Dexie,
 * Outbox) gehören. Weicht es vom Team ab, das der Server für die Sitzung auflöst (JWT `mid`, Rückfall
 * nach Entfernen aus dem Team, Teamwechsel in einem anderen Tab), antwortet `requireAuth` mit 409
 * `team_gewechselt` – statt die Daten still in ein anderes Team zu schreiben.
 *
 * Bewusst ohne Next-/Server-Abhängigkeiten – auch im Client importierbar.
 */

export const TEAM_HEADER = 'x-campcheck-team'

/**
 * Prüft das erwartete Team gegen das aufgelöste. Ohne Header (ältere Clients, Integrationen,
 * Geräte ohne Team in den Offline-Daten) gibt es keine Prüfung.
 */
export function teamPasst(erwartet: string | null | undefined, aufgeloest: string): boolean {
  const wert = erwartet?.trim()
  return !wert || wert === aufgeloest
}
