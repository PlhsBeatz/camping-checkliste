/**
 * Gemeinsame zod-Schemas für fachliche Body-Felder mehrerer API-Routen.
 * Allgemeine Bausteine (zText, zId, zCount …) liegen in `api-handler.ts`.
 */
import { z } from 'zod'
import { zCount, zDate, zOptId, zText } from '@/lib/api-handler'
import { MENGEN_REGEL_TYPEN, type MengenRegel } from '@/lib/packing-quantity'

/** Optionales Datum, Formulare schicken leere Felder teils als '' */
export const zNullableDate = z.union([zDate, z.literal('')]).nullish()

/** Buchungsfelder eines Aufenthalts (StayBookingFields) */
export const zStayBookingFields = z.object({
  platznummer: zText(100).nullish(),
  buchungsnummer: zText(200).nullish(),
  buchungsstatus: z.enum(['angefragt', 'gebucht', 'bezahlt', 'storniert']).nullish(),
  checkin_zeit: zText(100).nullish(),
  checkout_zeit: zText(100).nullish(),
  zugangscode: zText(100).nullish(),
  unterkunftstyp: zText(200).nullish(),
  preis_gesamt: z.number().min(0).max(1_000_000).nullish(),
  waehrung: zText(10).nullish(),
  anzahlung_betrag: z.number().min(0).max(1_000_000).nullish(),
  restzahlung_faellig_am: zNullableDate,
  buchungsdatum: zNullableDate,
  stornierungsfrist: zNullableDate,
  extras_json: z.string().max(20_000).nullish(),
  kontakt_platz: zText(500).nullish(),
  notizen_buchung: zText(5000).nullish(),
})

export const zCampingStayEmailTyp = z.enum([
  'reservierungsbestaetigung',
  'buchungsbestaetigung',
  'zahlungsbestaetigung',
  'vor_anreise',
  'stornierung',
  'sonstiges',
])

export const zFaelligkeitKategorie = z.enum(['sicherheit', 'fahrzeug', 'ausruestung', 'versicherung', 'sonstiges'])
export const zFaelligkeitTyp = z.enum(['festes_datum', 'intervall', 'alter_anzeige'])
export const zIntervallEinheit = z.enum(['tage', 'monate', 'jahre'])
export const zIntervallRhythmus = z.enum(['taggenau', 'monatsende'])
export const zFaelligkeitEreignisTyp = z.enum(['erledigt', 'quittiert', 'notiz'])
export const zIntervallWert = z.number().int().min(0).max(10_000)
export const zWarnungTage = z.number().int().min(0).max(3650)

export const zVerbrauchMessmodus = z.enum(['abnahme', 'zunahme'])
export const zMitreisendenTyp = z.enum(['pauschal', 'alle', 'ausgewaehlte'])

/**
 * Mengenregel: Typ wird geprüft, die Details normalisiert `parseRegel` beim Speichern.
 * Größe begrenzt (Stufen-Liste).
 */
export const zMengenRegel = z
  .looseObject({ typ: z.enum(MENGEN_REGEL_TYPEN as [MengenRegel['typ'], ...MengenRegel['typ'][]]) })
  .refine((v) => JSON.stringify(v).length <= 5000, 'Mengenregel zu groß')
  .transform((v) => v as unknown as MengenRegel)

/** Koordinaten */
export const zLat = z.number().min(-90).max(90)
export const zLng = z.number().min(-180).max(180)

/** Liste kurzer Texte (Tags, Pros/Cons, Links …) */
export const zTextList = (maxItems = 100, maxLen = 500) => z.array(zText(maxLen)).max(maxItems)

/** Mitreisender → Sitz-Transportmittel */
export const zSitzTransportMap = z.record(z.string().max(100), zOptId.nullable())

/** Mengen-Feld der Stammdaten (Standardanzahl) */
export const zStandardAnzahl = zCount
