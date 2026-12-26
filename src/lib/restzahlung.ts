/**
 * Offene Restzahlung einer Buchung (#536) – eine Rechnung für Buchungsdetails, Formular, „Heute“ und Push.
 * Client- und servertauglich.
 */
import type { createTranslator } from 'next-intl'
import type { Nachrichten } from '@/lib/i18n/messages'

export interface RestzahlungAngaben {
  preis_gesamt?: number | null
  anzahlung_betrag?: number | null
  buchungsstatus?: string | null
}

export type Restzahlung =
  /** Bezahlt, storniert oder durch die Anzahlung gedeckt */
  | { offen: false }
  /** `betrag: null`: ohne Gesamtpreis nicht berechenbar – nie raten */
  | { offen: true; betrag: number | null }

/** Ab so vielen Tagen vor der Fälligkeit gilt eine Restzahlung als bald fällig */
export const RESTZAHLUNG_BALD_TAGE = 7

const zahl = (v: number | null | undefined): number | null => (v != null && Number.isFinite(v) ? v : null)

/**
 * Gesamtpreis minus Anzahlung. Ob die Anzahlung schon überwiesen ist, weiß die App nicht – offen ist
 * deshalb immer der Rest nach der Anzahlung.
 */
export function berechneRestzahlung(buchung: RestzahlungAngaben): Restzahlung {
  if (buchung.buchungsstatus === 'bezahlt' || buchung.buchungsstatus === 'storniert') return { offen: false }
  const preis = zahl(buchung.preis_gesamt)
  if (preis === null) return { offen: true, betrag: null }
  // Auf Cent runden: 0.3 - 0.1 ergibt sonst 0.19999999999999998
  const rest = Math.round((preis - (zahl(buchung.anzahlung_betrag) ?? 0)) * 100) / 100
  return rest > 0 ? { offen: true, betrag: rest } : { offen: false }
}

type FeedT = ReturnType<typeof createTranslator<Nachrichten, 'heute.feed'>>

/** „in 5 Tagen fällig“, „heute fällig“, „seit 2 Tagen überfällig“ (Texte aus `heute.feed`) */
export function faelligkeitText(t: FeedT, tage: number): string {
  if (tage < 0) return t('ueberfaelligSeit', { tage: Math.abs(tage) })
  if (tage === 0) return t('heuteFaellig')
  if (tage === 1) return t('morgenFaellig')
  return t('faelligIn', { tage })
}
