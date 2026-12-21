/**
 * Erneute Sync-Versuche nach dem Wiederverbinden.
 *
 * Auf dem Handy meldet der Browser „online“ oft, bevor Daten wirklich durchgehen: Die erste Sendung
 * scheitert mit einem Netzwerkfehler. Solange die Outbox dann noch offene Einträge hat, versucht der
 * Offline-Banner es mit wachsendem Abstand erneut. Vom Server abgelehnte Einträge zählen nicht als
 * offen und lösen keine Wiederholung aus.
 */
export const SYNC_WIEDERHOLUNG_MS = [2_000, 5_000, 10_000, 20_000, 30_000] as const

/** Wartezeit vor dem Versuch Nr. `versuch` (0-basiert); `null` = keine weiteren automatischen Versuche */
export function naechsteSyncWiederholung(versuch: number): number | null {
  return versuch >= 0 ? (SYNC_WIEDERHOLUNG_MS[versuch] ?? null) : null
}
