import amPlatz from '../../../docs/handbuch/am-platz.md'
import ausruestungUndTechnik from '../../../docs/handbuch/ausruestung-und-technik.md'
import einrichten from '../../../docs/handbuch/einrichten.md'
import packen from '../../../docs/handbuch/packen.md'
import uebersicht from '../../../docs/handbuch/README.md'
import reise from '../../../docs/handbuch/reise.md'
import type { HilfeKapitelName } from './ziele'
import type { HilfeKapitel } from './typen'

/** Alle Texte in einem Paket: Wer die Hilfe einmal geöffnet hat, kann ohne Netz alle Kapitel lesen. */
export const HANDBUCH: Record<HilfeKapitelName, HilfeKapitel> = {
  packen,
  reise,
  'am-platz': amPlatz,
  'ausruestung-und-technik': ausruestungUndTechnik,
  einrichten,
}

export const HANDBUCH_UEBERSICHT: HilfeKapitel = uebersicht
