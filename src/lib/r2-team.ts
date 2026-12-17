/**
 * Team-Präfix für Dateien im Bucket CAMPING_PHOTOS (#407, Plan §5.4).
 *
 * Neue Dateien eines Teams liegen unter `m/<mandantId>/…` (z. B. `m/<team>/cp/<platz>/<foto>.webp`).
 * Bestandsdateien ohne Präfix (`cp/…`, `opt/…`, `booking-eml/…`) zieht die Umzugsroute
 * (`/api/admin/r2-umzug`) je Team um. Bis alle Umgebungen umgezogen sind, akzeptiert der
 * Team-Zugriff Altschlüssel noch – danach `R2_ALTSCHLUESSEL_ERLAUBT` auf `false` setzen.
 *
 * Teamübergreifend und ohne Präfix bleiben: der Wohnwagen-Katalog (`wwk/…`) und die täglichen
 * D1-Sicherungen (`d1-backups/…`). Diese Pfade nutzen den Bucket direkt, nie `teamBucket`.
 */
import type { R2Bucket, R2GetOptions, R2PutOptions } from '@cloudflare/workers-types'

export const TEAM_R2_PRAEFIX = 'm/'

/** Übergangsschalter: Schlüssel ohne Team-Präfix (vor dem Umzug) im Team-Zugriff zulassen */
export const R2_ALTSCHLUESSEL_ERLAUBT = true

const MANDANT_ID_MUSTER = /^[A-Za-z0-9_-]{1,64}$/

function pruefeMandantId(mandantId: string): void {
  if (!MANDANT_ID_MUSTER.test(mandantId)) {
    throw new Error(`Ungültige Team-ID für R2-Schlüssel: ${JSON.stringify(mandantId)}`)
  }
}

/** Präfix aller Dateien eines Teams, z. B. `m/mandant_bestand/` */
export function teamR2Praefix(mandantId: string): string {
  pruefeMandantId(mandantId)
  return `${TEAM_R2_PRAEFIX}${mandantId}/`
}

/** Schlüssel einer Datei im Team-Bereich: `m/<mandantId>/<pfad>` */
export function teamR2Key(mandantId: string, pfad: string): string {
  const rest = pfad.replace(/^\/+/, '')
  if (rest.length === 0) throw new Error('Leerer R2-Pfad')
  return `${teamR2Praefix(mandantId)}${rest}`
}

/** Trägt der Schlüssel schon ein (beliebiges) Team-Präfix? */
export function hatTeamPraefix(key: string): boolean {
  return key.startsWith(TEAM_R2_PRAEFIX)
}

/** Schlüssel mit dem Präfix eines anderen Teams – nie zulässig */
export function fremdesTeamPraefix(key: string, mandantId: string): boolean {
  return hatTeamPraefix(key) && !key.startsWith(teamR2Praefix(mandantId))
}

/**
 * Darf das Team diesen Schlüssel lesen/schreiben/löschen?
 * Eigenes Präfix immer; Altschlüssel ohne Präfix nur in der Übergangszeit.
 */
export function r2KeyGehoertZumTeam(
  key: string,
  mandantId: string,
  altschluesselErlaubt: boolean = R2_ALTSCHLUESSEL_ERLAUBT
): boolean {
  if (key.startsWith(teamR2Praefix(mandantId))) return true
  return altschluesselErlaubt && !hatTeamPraefix(key)
}

/** Zielschlüssel beim Umzug: Altschlüssel bekommt das Team-Präfix, sonst unverändert */
export function umzugsZiel(mandantId: string, key: string): string {
  return hatTeamPraefix(key) ? key : teamR2Key(mandantId, key)
}

export class FremderR2SchluesselError extends Error {
  constructor(key: string) {
    super(`R2-Schlüssel gehört nicht zum aktiven Team: ${key}`)
    this.name = 'FremderR2SchluesselError'
  }
}

export interface TeamBucket {
  readonly mandantId: string
  get: R2Bucket['get']
  put(key: string, value: Parameters<R2Bucket['put']>[1], options?: R2PutOptions): ReturnType<R2Bucket['put']>
  delete(keys: string | string[]): Promise<void>
}

/**
 * Bucket-Zugriff eines Teams: jeder Schlüssel wird vor get/put/delete geprüft. Ein Schlüssel eines
 * anderen Teams wirft `FremderR2SchluesselError` – auch wenn eine Route aus Versehen einen fremden
 * Datenbankwert durchreicht.
 */
export function teamBucket(bucket: R2Bucket, mandantId: string): TeamBucket {
  pruefeMandantId(mandantId)
  const pruefe = (key: string) => {
    if (!r2KeyGehoertZumTeam(key, mandantId)) throw new FremderR2SchluesselError(key)
  }
  return {
    mandantId,
    get: ((key: string, options?: R2GetOptions) => {
      pruefe(key)
      return bucket.get(key, options)
    }) as R2Bucket['get'],
    put: (key, value, options) => {
      pruefe(key)
      return bucket.put(key, value, options)
    },
    delete: async (keys) => {
      const liste = Array.isArray(keys) ? keys : [keys]
      liste.forEach(pruefe)
      await bucket.delete(keys)
    },
  }
}
