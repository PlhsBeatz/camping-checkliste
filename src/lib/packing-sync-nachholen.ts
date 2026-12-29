import type { PackingSyncMessage, PackingSyncPatchOp } from '@/lib/packing-sync'

/**
 * Packlisten-Nachrichten anderer Geräte zurückhalten statt verwerfen (#554).
 *
 * Solange eigene Änderungen gespeichert werden oder eine Sperrzeit läuft, darf der Server-Stand
 * nicht in die Liste. Die Nachrichten warten hier und werden danach nachgeholt:
 * - Patches werden gesammelt und in Server-Reihenfolge angewendet – ohne D1-Abruf. Das ist wichtig,
 *   weil jeder eigene Haken als Echo zurückkommt.
 * - „Liste geändert“ führt zu genau einem gebündelten Abruf.
 */

/** Prüfabstand; länger als die Bündelung in `usePackingSync`, damit das letzte eigene Echo dabei ist */
export const NACHHOL_TAKT_MS = 400
const FEHLER_ABSTAND_MS = 10_000
const MAX_FEHLVERSUCHE = 3

/**
 * - `ok`: Stand übernommen
 * - `veraltet`: Liste wurde während des Abrufs geändert, Antwort verworfen → erneut laden
 * - `wartet`: eigene Änderungen liegen noch in der Outbox → weiter mit `anstossen()`
 */
export type NachladeErgebnis = 'ok' | 'veraltet' | 'fehler' | 'wartet'

export interface SyncNachholerOptionen {
  istOffline: () => boolean
  /** Eigene Änderung oder anderer Abruf läuft */
  istBeschaeftigt: () => boolean
  /** Restliche Sperrzeit für alle Nachrichten */
  sperreMs: () => number
  /** Restlicher Mindestabstand zum letzten Abruf (nur für das Nachladen) */
  abrufPauseMs: () => number
  wendePatchesAn: (patches: PackingSyncPatchOp[]) => void
  /** `istAktuell` wird falsch, sobald der Nachholer beendet ist (z. B. anderer Urlaub) */
  ladeNach: (istAktuell: () => boolean) => Promise<NachladeErgebnis>
}

export interface SyncNachholer {
  melde: (message: PackingSyncMessage, empfangenUm: number) => void
  /** Ein anderer Abruf, begonnen um `gestartetUm`, wurde übernommen: ältere Meldungen sind erledigt */
  abgerufen: (gestartetUm: number) => void
  /** Wartendes erneut prüfen (wieder online, Outbox gesendet) */
  anstossen: () => void
  beende: () => void
}

export function erstelleSyncNachholer(o: SyncNachholerOptionen): SyncNachholer {
  let patches: PackingSyncPatchOp[] = []
  /** Empfangszeit der letzten offenen „Liste geändert“-Meldung */
  let nachladenSeit: number | null = null
  let abgerufenUm = 0
  let timer: ReturnType<typeof setTimeout> | null = null
  let laeuft = false
  let beendet = false
  let fehlversuche = 0
  /** Falsch nach eigener Änderung, bis ein voller Takt ohne weitere vergangen ist */
  let ruhig = true
  /** Timer wartet nur auf den Mindestabstand zum Nachladen – Patches dürfen sofort durch */
  let nurAbrufPause = false

  const plane = (ms: number) => {
    if (timer) clearTimeout(timer)
    nurAbrufPause = false
    timer = setTimeout(pruefe, ms)
  }

  const wendeAn = () => {
    if (patches.length === 0) return
    const offen = patches
    patches = []
    o.wendePatchesAn(offen)
  }

  const lade = async () => {
    const seit = nachladenSeit
    nachladenSeit = null
    // Bisherige Patches stecken im Abruf; während des Abrufs eintreffende folgen danach
    patches = []
    laeuft = true
    let ergebnis: NachladeErgebnis
    try {
      ergebnis = await o.ladeNach(() => !beendet)
    } catch {
      ergebnis = 'fehler'
    }
    laeuft = false
    if (beendet) return

    if (ergebnis !== 'ok') nachladenSeit ??= seit
    if (ergebnis === 'wartet') return
    if (ergebnis === 'fehler') {
      fehlversuche += 1
      if (fehlversuche < MAX_FEHLVERSUCHE) plane(FEHLER_ABSTAND_MS)
      return
    }
    fehlversuche = 0
    if (ergebnis === 'veraltet') ruhig = false
    plane(NACHHOL_TAKT_MS)
  }

  function pruefe() {
    if (timer) clearTimeout(timer)
    timer = null
    if (beendet || laeuft) return
    if (patches.length === 0 && nachladenSeit === null) {
      ruhig = true
      return
    }
    if (o.istOffline()) return
    if (o.istBeschaeftigt()) {
      ruhig = false
      plane(NACHHOL_TAKT_MS)
      return
    }
    if (!ruhig) {
      ruhig = true
      plane(NACHHOL_TAKT_MS)
      return
    }
    const sperre = o.sperreMs()
    if (sperre > 0) {
      plane(sperre)
      return
    }
    if (nachladenSeit === null) {
      wendeAn()
      return
    }
    const pause = o.abrufPauseMs()
    if (pause > 0) {
      wendeAn()
      plane(pause)
      nurAbrufPause = true
      return
    }
    void lade()
  }

  return {
    melde(message, empfangenUm) {
      if (beendet) return
      if (message.type === 'packing-patch') {
        patches.push(...message.patches)
        // Direkt anwenden, wenn nichts dagegen spricht – sonst übernimmt der laufende Timer
        if (!timer || nurAbrufPause) pruefe()
        return
      }
      if (empfangenUm <= abgerufenUm) return
      nachladenSeit = empfangenUm
      fehlversuche = 0
      if (!timer) plane(NACHHOL_TAKT_MS)
    },
    abgerufen(gestartetUm) {
      abgerufenUm = Math.max(abgerufenUm, gestartetUm)
      if (nachladenSeit !== null && nachladenSeit <= abgerufenUm) nachladenSeit = null
    },
    anstossen() {
      fehlversuche = 0
      if (!beendet && !timer) plane(NACHHOL_TAKT_MS)
    },
    beende() {
      beendet = true
      if (timer) clearTimeout(timer)
      timer = null
      patches = []
      nachladenSeit = null
    },
  }
}
