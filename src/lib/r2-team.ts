/**
 * Team-Präfix für Dateien im Bucket CAMPING_PHOTOS (#407, Plan §5.4).
 *
 * Neue Dateien eines Teams liegen unter `m/<mandantId>/…` (z. B. `m/<team>/cp/<platz>/<foto>.webp`).
 * Staging und Produktion sind umgezogen (Dezember 2026), der Team-Zugriff akzeptiert Schlüssel ohne
 * Präfix (`cp/…`, `opt/…`, `booking-eml/…`) nicht mehr. Kommen sie über eine alte Sicherung zurück,
 * stellt der Team-Import sie um (`schluesselImTeam`); nach einem Restore der ganzen Datenbank zieht
 * die Umzugsroute (`/api/admin/r2-umzug`) sie nach.
 *
 * Teamübergreifend und ohne Präfix bleiben: der Wohnwagen-Katalog (`wwk/…`) und die täglichen
 * D1-Sicherungen (`backups/d1/…`). Diese Pfade nutzen den Bucket direkt, nie `teamBucket`.
 *
 * Als Altschlüssel zählen nur die Präfixe, unter denen Teams früher Dateien abgelegt haben
 * (`ALT_TEAM_PRAEFIXE`) – nie Plattformpfade. Sonst könnte ein Team über einen präparierten Import
 * auf `backups/…` oder `wwk/…` verweisen und diese Dateien lesen, überschreiben oder löschen.
 */
import type { R2Bucket, R2GetOptions, R2PutOptions } from '@cloudflare/workers-types'

export const TEAM_R2_PRAEFIX = 'm/'

/** Präfixe der Team-Dateien vor dem Umzug (Fotos Campingplatz/Optimierung, Buchungs-Mails) */
export const ALT_TEAM_PRAEFIXE = ['cp/', 'opt/', 'booking-eml/'] as const

/** Teamübergreifender Wohnwagen-Katalog: für Teams nur lesend (Grundriss-Bilder) */
export const KATALOG_R2_PRAEFIX = 'wwk/'

/** Schlüssel ohne Team-Präfix (vor dem Umzug) im Team-Zugriff zulassen? Seit dem Umzug der Produktion nicht mehr. */
export const R2_ALTSCHLUESSEL_ERLAUBT: boolean = false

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

/** Altschlüssel einer Team-Datei (vor dem Umzug), z. B. `cp/<platz>/<foto>.webp` */
export function istAltTeamSchluessel(key: string): boolean {
  return ALT_TEAM_PRAEFIXE.some((p) => key.startsWith(p) && key.length > p.length)
}

/** Schlüssel mit dem Präfix eines anderen Teams – nie zulässig */
export function fremdesTeamPraefix(key: string, mandantId: string): boolean {
  return hatTeamPraefix(key) && !key.startsWith(teamR2Praefix(mandantId))
}

/**
 * Darf das Team diesen Schlüssel lesen/schreiben/löschen?
 * Eigenes Präfix immer; Altschlüssel (`ALT_TEAM_PRAEFIXE`) nur mit `altschluesselErlaubt`; sonst nie.
 */
export function r2KeyGehoertZumTeam(
  key: string,
  mandantId: string,
  altschluesselErlaubt: boolean = R2_ALTSCHLUESSEL_ERLAUBT
): boolean {
  const eigen = teamR2Praefix(mandantId)
  if (key.startsWith(eigen)) return key.length > eigen.length
  return altschluesselErlaubt && istAltTeamSchluessel(key)
}

/**
 * Darf ein Fahrzeug des Teams auf dieses Grundriss-Bild verweisen? Bilder aus dem Katalog (`wwk/…`,
 * nur lesend) oder Dateien des Teams.
 */
export function grundrissSchluesselZulaessig(key: string, mandantId: string): boolean {
  if (key.startsWith(KATALOG_R2_PRAEFIX) && key.length > KATALOG_R2_PRAEFIX.length) return true
  return r2KeyGehoertZumTeam(key, mandantId)
}

/** Zielschlüssel beim Umzug: Altschlüssel bekommt das Team-Präfix, sonst unverändert (nur für `istAltTeamSchluessel`) */
export function umzugsZiel(mandantId: string, key: string): string {
  return hatTeamPraefix(key) ? key : teamR2Key(mandantId, key)
}

/** Schlüssel aus einer Sicherung: Altschlüssel in den Bereich des Teams umstellen, alle anderen unverändert */
export function schluesselImTeam(mandantId: string, key: string): string {
  return istAltTeamSchluessel(key) ? umzugsZiel(mandantId, key) : key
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
