/**
 * Datenbank-Adapter für Cloudflare D1
 * Dieser Adapter bietet Funktionen für die Interaktion mit der D1-Datenbank
 * unter Verwendung der deutschen Tabellennamen aus dem ursprünglichen Schema.
 */

import { D1Database, D1PreparedStatement, R2Bucket } from '@cloudflare/workers-types'
import { getCloudflareContext } from '@opennextjs/cloudflare'
import type { MengenRegel } from './packing-quantity'
import { parseRegel, serializeRegel } from './packing-quantity'
import type { UserPushSettings } from './push-settings'
import { DEFAULT_REISE_GPS_MODE, parseReiseGpsMode, type ReiseGpsMode } from './reise-gps-settings'
import {
  normalizeHubAnlass,
  type ChecklisteHubAnlass,
} from './checkliste-hub-anlass'
import { normalizeCalendarDate, todayInAppTimezone } from './app-timezone'
import {
  isFutureVacationForEquipmentReplace,
  optionalCalendarYmd,
} from './equipment-lifecycle'
import {
  dayBeforeYmd,
  defaultTransportIdsForDate,
  effectiveStuetzlast,
  iconKeyFromFahrzeugtyp,
  inferFahrzeugtypFromIconOrName,
  isAnbau,
  isFahrzeugtyp,
  isGezogen,
  isTransportActiveOn,
  isZugfaehig,
  resolveVacationPackTransportId,
  supportsGrundriss,
  vacationActivityDate,
  zulGesamtgewichtForAnbau,
  type Fahrzeugtyp,
} from './transport-types'
import { filterVehiclesByGruppeIds } from './pauschal-gruppen'
import { germanLandName, germanRegionName } from './place-value-normalize'

export { filterVehiclesByGruppeIds }

export interface Vacation {
  id: string
  titel: string
  startdatum: string
  abfahrtdatum?: string | null
  enddatum: string
  reiseziel_name: string
  reiseziel_adresse?: string | null
  land_region?: string | null
  /** Standardansicht der Packliste: 'packliste' oder 'alles'. Default: 'packliste' */
  packliste_default_ansicht?: 'packliste' | 'alles' | null
  /** Push „Endstände erfassen“ bereits gesendet */
  push_verbrauch_endstand_sent?: number
  created_at: string
}

export interface PackingItem {
  id: string
  packliste_id: string
  gegenstand_id: string
  anzahl: number
  gepackt: boolean
  /** Vorgemerkt durch Kind (noch nicht von Admin bestätigt) */
  gepackt_vorgemerkt?: boolean
  gepackt_vorgemerkt_durch?: string | null
  bemerkung?: string | null
  transport_id?: string | null
  transport_name?: string
  mitreisenden_typ: 'pauschal' | 'alle' | 'ausgewaehlte'
  mitreisende?: PackingItemMitreisender[] // Zugeordnete Mitreisende mit Gepackt-Status
  was: string // Gejoint aus ausruestungsgegenstaende oder temporär: aus packlisten_eintraege_temporaer
  kategorie: string // Gejoint
  hauptkategorie: string // Gejoint
  details?: string
  einzelgewicht?: number
  /** Urlaubsspezifisches Gewicht (Override der Ausrüstung), nur bei normalen Einträgen */
  einzelgewicht_override?: number | null
  /** Stammdaten-Gewicht aus der Ausrüstung (ohne Override) */
  ausruestung_einzelgewicht?: number | null
  /** Status des Ausrüstungsgegenstands (z.B. "Normal", "Immer gepackt") */
  status?: string
  /** Nachfolger in der Ausrüstung, falls dieser Eintrag ausgemustert wurde */
  ersetzt_durch_id?: string | null
  ersetzt_durch_was?: string | null
  /** Erst am Abreisetag zu packen – im Packliste-Modus nur an diesem Tag anzeigen */
  erst_abreisetag_gepackt?: boolean
  created_at: string
  /** Nur für diese Packliste, nicht in der Ausrüstung gespeichert */
  is_temporaer?: boolean
  /** Nur bei temporären Einträgen: bearbeitbare Kategorie-ID */
  kategorie_id?: string
  /** Intern für Sortierung (hauptkategorie/kategorie Reihenfolge) */
  orderHk?: number
  orderK?: number
  /** Gruppen-Zuordnung für pauschale Einträge (Mehrgruppen-Urlaube) */
  pauschal_gruppen_modus?: PauschalGruppenModus
  verantwortliche_gruppe_id?: string | null
  verantwortliche_gruppe_name?: string | null
  gruppen?: PackingItemGruppe[]
}

export interface PackingItemMitreisender {
  mitreisender_id: string
  mitreisender_name: string
  gepackt: boolean
  /** Vorgemerkt (noch nicht von Admin bestätigt) */
  gepackt_vorgemerkt?: boolean
  /** Pro-Person-Anzahl; bei undefined wird item.anzahl verwendet */
  anzahl?: number
  /** Pro-Person-Transport; bei undefined wird item.transport_id verwendet */
  transport_id?: string | null
  transport_name?: string
  /** Urlaubsspezifisches Gewicht nur für diese Person */
  einzelgewicht_override?: number | null
}

export type PauschalGruppenModus = 'offen' | 'einmal' | 'pro_gruppe' | 'ausgewaehlte_gruppen'

export interface PackingItemGruppe {
  id: string
  gruppe_id: string
  gruppe_name?: string
  gepackt: boolean
  gepackt_vorgemerkt?: boolean
  gepackt_vorgemerkt_durch?: string | null
  anzahl?: number
}

export interface Mitreisender {
  id: string
  name: string
  user_id?: string | null
  /** E-Mail des zugeordneten Users (nur wenn user_id gesetzt) */
  user_email?: string | null
  /** Rolle des zugeordneten Users (nur wenn user_id gesetzt) */
  user_role?: UserRole | null
  /** @deprecated Nutze gruppe_id / Reisegruppe */
  is_default_member: boolean
  /** Reisegruppe */
  gruppe_id?: string | null
  gruppe_name?: string | null
  /** Personentyp für Pack-Logik */
  personentyp?: Personentyp
  /** Gruppe wird bei neuen Urlauben vorausgewählt */
  urlaub_standard_mitnehmen?: boolean
  farbe?: string | null
  /** Körpergewicht in kg (Stammdaten) */
  koerpergewicht?: number | null
  /** Sitzfahrzeug im Urlaubskontext (urlaub_mitreisende.transport_id) */
  sitz_transport_id?: string | null
  created_at: string
}

export type Personentyp = 'erwachsen' | 'kind'

export interface MitreisendenGruppe {
  id: string
  name: string
  sort_order: number
  ist_standard_familie: boolean
  urlaub_standard_mitnehmen: boolean
  created_at: string
}

export interface EquipmentItem {
  id: string
  was: string
  kategorie_id: string
  kategorie_titel?: string
  hauptkategorie_titel?: string
  transport_id: string | null
  transport_name?: string
  einzelgewicht: number
  standard_anzahl: number
  status: string
  details: string
  is_standard: boolean // Immer dabei
  erst_abreisetag_gepackt?: boolean // Erst am Abreisetag packen
  mitreisenden_typ: 'pauschal' | 'alle' | 'ausgewaehlte'
  standard_mitreisende?: string[] // IDs der standardmäßig zugeordneten Mitreisenden
  in_pauschale_inbegriffen?: boolean // Gewicht in Pauschale (Kategorie/Hauptkategorie) enthalten
  tags?: Tag[] // Zugeordnete Tags
  links?: EquipmentLink[]
  /**
   * Dynamische Mengenregel (optional). Wird beim Generieren der Packliste
   * abhängig von Reisedauer und Mitreisenden-Typ (Erwachsener/Kind)
   * ausgewertet. `null`/undefined → Fallback auf `standard_anzahl`.
   */
  mengenregel?: MengenRegel | null
  created_at: string
  /** Optionales Anschaffungsdatum (YYYY-MM-DD), nur wenn das Alter zählt */
  anschaffungsdatum?: string | null
  /** Gesetztes Datum, sobald Status Ausgemustert ist */
  ausgemustert_am?: string | null
  /** Nachfolger nach Ersetzen */
  ersetzt_durch_id?: string | null
}

export interface EquipmentLink {
  id: string
  gegenstand_id: string
  url: string
  created_at: string
}

export interface TransportVehicle {
  id: string
  name: string
  /** Packlisten-Icon: caravan | car | truck | bus | … */
  icon?: string | null
  zul_gesamtgewicht: number
  eigengewicht: number
  fest_installiert_mitrechnen: boolean
  fahrzeugtyp?: string | null
  hersteller?: string | null
  modell?: string | null
  max_stuetzlast?: number | null
  max_traglast?: number | null
  aktiv_von?: string | null
  aktiv_bis?: string | null
  ersetzt_durch_id?: string | null
  traeger_transport_id?: string | null
  /** Haushalt (mitreisenden_gruppe) */
  gruppe_id?: string | null
  gruppe_name?: string | null
  /** Bei Urlauben der zugehörigen Haushalte standardmäßig vorauswählen */
  urlaub_standard?: boolean
  /** Baujahr (optional, für Katalog-Lookup) */
  baujahr?: number | null
  /** Legacy/Fallback-Länge in Metern (Platzierung: siehe laenge_aufbau_m / laenge_gesamt_m) */
  laenge_m?: number | null
  /** Außenbreite in Metern (optional, Wohnwagen-Platzierung) */
  breite_m?: number | null
  /** Gesamtlänge inkl. Deichsel (m) */
  laenge_gesamt_m?: number | null
  /** Aufbaulänge außen ohne Deichsel (m) – bevorzugt für Platzierungs-Rechteck */
  laenge_aufbau_m?: number | null
  /** 1 = Deichsel im Grundriss-Bild enthalten, 0 = nicht, null = unbekannt */
  deichsel_im_bild?: number | null
  /** Freitext zur Maß-/Skalierungsklarheit */
  mass_hinweis?: string | null
  /** Polygon in Metern relativ zur Fahrzeugmitte, JSON `[[x,y],…]` */
  grundriss_json?: string | null
  /** R2-Key für Grundriss-Bild (optional, aus Netz-Katalog) */
  grundriss_bild_r2_key?: string | null
  grundriss_bild_content_type?: string | null
  created_at: string
}

export type TransportVehicleInput = {
  name: string
  icon?: string | null
  zulGesamtgewicht: number
  eigengewicht: number
  festInstalliertMitrechnen?: boolean
  fahrzeugtyp?: string | null
  hersteller?: string | null
  modell?: string | null
  maxStuetzlast?: number | null
  maxTraglast?: number | null
  aktivVon?: string | null
  aktivBis?: string | null
  ersetztDurchId?: string | null
  traegerTransportId?: string | null
  /** Haushalt; fehlt → Standard-Haushalt */
  gruppeId?: string | null
  urlaubStandard?: boolean
  baujahr?: number | null
  laengeM?: number | null
  breiteM?: number | null
  grundrissJson?: string | null
}

export interface WohnwagenKatalogEntry {
  id: string
  hersteller: string
  modell: string
  baujahr_von?: number | null
  baujahr_bis?: number | null
  laenge_m: number
  breite_m: number
  laenge_gesamt_m?: number | null
  laenge_aufbau_m?: number | null
  deichsel_im_bild?: number | null
  mass_hinweis?: string | null
  grundriss_json?: string | null
  source_url?: string | null
  grundriss_bild_url?: string | null
  r2_object_key?: string | null
  content_type?: string | null
  refreshed_at?: string | null
  notes?: string | null
}

export interface TransportVehicleFestgewichtManuell {
  id: string
  transport_id: string
  titel: string
  gewicht: number
  created_at: string
}

export interface Category {
  id: string
  titel: string
  hauptkategorie_id: string
  reihenfolge: number
  pauschalgewicht?: number | null
  pauschal_pro_person?: boolean
  pauschal_transport_id?: string | null
}

export interface MainCategory {
  id: string
  titel: string
  reihenfolge: number
  pauschalgewicht?: number | null
  pauschal_pro_person?: boolean
  pauschal_transport_id?: string | null
}

/** Kategorie für die Verwaltungs-Ansicht der Tags (z. B. Zeit, Aktivitäten) */
export interface TagKategorie {
  id: string
  titel: string
  reihenfolge: number
  created_at: string
}

export interface Tag {
  id: string
  titel: string
  farbe?: string | null
  icon?: string | null
  beschreibung?: string | null
  tag_kategorie_id: string
  reihenfolge: number
  created_at: string
}

export type CampingplatzTyp = 'Durchreise' | 'Urlaubsplatz' | 'Stellplatz'

export interface CampingplatzFoto {
  id: string
  campingplatz_id: string
  sort_index: number
  is_cover: boolean
  source: 'google' | 'upload'
  google_photo_name: string | null
  r2_object_key: string | null
  content_type: string
  /** JSON-Array von Attribution-Strings (Google Places) */
  google_attributions_json: string | null
  created_at: string
}

export interface Campingplatz {
  id: string
  name: string
  land: string
  bundesland?: string | null
  ort: string
  webseite?: string | null
  video_link?: string | null
  platz_typ: CampingplatzTyp
  pros: string[]
  cons: string[]
  adresse?: string | null
  lat?: number | null
  lng?: number | null
  /** Google Places Photo Resource-Name (z. B. places/ChIJ.../photos/...) */
  photo_name?: string | null
  is_archived: boolean
  /** Auf Wunschliste (aktive Plätze); unabhängig vom Archiv */
  aufwunschliste: boolean
  /** Top-Lieblingsplatz */
  top_favorit: boolean
  /** Link zum Platzplan auf der Plätze-Webseite */
  platzplan_url?: string | null
  /** URL-Vorlage mit {platznummer} Platzhalter */
  platzplan_url_vorlage?: string | null
  platzplan_hinweis?: string | null
  google_place_id?: string | null
  telefon?: string | null
  oeffnungszeiten?: string | null
  /** Letzte Hintergrund- oder manuelle Datenprüfung (Google/Website) */
  daten_geprueft_am?: string | null
  created_at: string
  updated_at?: string
  /** Aus JOIN campingplatz_fotos (is_cover = 1) */
  cover_foto_id?: string | null
  cover_r2_object_key?: string | null
  cover_google_photo_name?: string | null
  /** Anzahl Urlaube mit diesem Campingplatz (API; Junction urlaub_campingplaetze) */
  urlaube_zuordnungen?: number
  /** Nur Listen-GET: gecachte Fahrt von der Nutzer-Heimat */
  route_from_home?: {
    distanceKm: number
    durationMinutes: number
    provider: 'google' | 'haversine'
  } | null
}

export interface CampingplatzRouteCacheEntry {
  user_id: string
  campingplatz_id: string
  distance_km: number
  duration_min: number
  provider: 'google' | 'haversine'
  encoded_polyline?: string | null
  return_encoded_polyline?: string | null
  updated_at: string
}

/** Routen-Cache zwischen zwei Campingplätzen (geografisch, nutzerunabhängig) */
export interface CampingplatzSegmentRouteCacheEntry {
  from_campingplatz_id: string
  to_campingplatz_id: string
  distance_km: number
  duration_min: number
  provider: 'google' | 'haversine'
  encoded_polyline?: string | null
  updated_at: string
}

export type RastplatzBewertung = 'empfehlung' | 'no_go'

export type RastplatzKategorie =
  | 'rastplatz'
  | 'tankstelle'
  | 'parkplatz'
  | 'autohof'
  | 'restaurant'
  | 'sonstiges'

export interface Rastplatz {
  id: string
  name: string
  bewertung: RastplatzBewertung
  kategorie: RastplatzKategorie
  merkmale: string[]
  bemerkungen: string | null
  adresse: string | null
  ort: string | null
  land: string | null
  bundesland: string | null
  lat: number
  lng: number
  google_place_id: string | null
  entdeckt_urlaub_id: string | null
  entdeckt_am: string | null
  is_archived: boolean
  created_at: string
  updated_at?: string
}

export interface PushSubscriptionRow {
  id: string
  user_id: string
  endpoint: string
  subscription_json: string
  created_at: string
  updated_at: string
}

/**
 * Eine konkrete Zuordnung eines Campingplatzes zu einem Urlaub inkl. Aufenthaltsdauer.
 * Ein Campingplatz kann einem Urlaub mehrfach zugeordnet sein (jeweils eigene `id`).
 */
export interface VacationCampingStay {
  id: string
  urlaub_id: string
  campingplatz_id: string
  start_datum: string | null
  end_datum: string | null
  sort_index: number | null
  notizen: string | null
  platznummer?: string | null
  buchungsnummer?: string | null
  buchungsstatus?: string | null
  checkin_zeit?: string | null
  checkout_zeit?: string | null
  zugangscode?: string | null
  unterkunftstyp?: string | null
  preis_gesamt?: number | null
  waehrung?: string | null
  anzahlung_betrag?: number | null
  restzahlung_faellig_am?: string | null
  buchungsdatum?: string | null
  stornierungsfrist?: string | null
  extras_json?: string | null
  kontakt_platz?: string | null
  notizen_buchung?: string | null
  /** Buchung endet absichtlich 1 Tag nach geplantem Aufenthalt (Abreisetag). */
  buchung_abreise_extra_tag?: number | null
  /** Tatsächliches Abreisedatum laut Buchung (wenn extra_tag). */
  buchung_end_datum?: string | null
  /** Optionaler Stellplatz-Pin (Sonnenausrichtung) */
  stellplatz_lat?: number | null
  stellplatz_lng?: number | null
  /** Gespeicherte Wohnwagen-Drehung in Grad (0 = Nord) */
  wohnwagen_heading_deg?: number | null
  created_at: string
  campingplatz: Campingplatz
}

export type UserRole = import('./user-roles').UserRole

export interface User {
  id: string
  email: string
  password_hash: string
  role: UserRole
  mitreisender_id: string | null
  password_reset_token?: string | null
  password_reset_expires?: string | null
  /** Nach Admin-Passwort-Reset: User muss beim nächsten Login Passwort ändern */
  must_change_password?: number
  /** Sitzungs-Widerruf (Migration 0079), siehe db-token-version.ts */
  token_version?: number
  /** Heimatadresse für Routenberechnung (frei formatiert) */
  heimat_adresse?: string | null
  heimat_lat?: number | null
  heimat_lng?: number | null
  /** Profil: Push-Benachrichtigungen grundsätzlich aktiv */
  push_notifications_enabled?: number
  /** Profil: Rastplatz-Empfehlungen per Push */
  push_rastplatz_nearby?: number
  /** Profil: Optimierungs-Fälligkeit per Push (Default an) */
  push_optimierung_faelligkeit?: number
  /** Profil: Verbrauchs-Endstände nach Heimkehr per Push (Default an) */
  push_verbrauch_endstand?: number
  /** Profil: Status eigener Feedback-Meldungen per Push (Default aus) */
  push_feedback?: number
  /** Profil: done | all (Default done) */
  push_feedback_mode?: string
  /** Profil: GPS-Modus – auto | on | off */
  reise_gps_mode?: string
  created_at: string
  updated_at: string
}

export interface Einladung {
  id: string
  token: string
  mitreisender_id: string
  role: 'admin' | 'standard'
  erstellt_von: string | null
  eingeladen_am: string
  angenommen_am: string | null
  ablauf: string | null
}

/** Tools: benutzerdefinierte Checklisten (Abfahrt, Einwintern, …) */
export interface Checkliste {
  id: string
  titel: string
  reihenfolge: number
  hub_anlass: ChecklisteHubAnlass
  created_at: string
  updated_at?: string
}

export interface ChecklisteKategorie {
  id: string
  checklist_id: string
  titel: string
  reihenfolge: number
  created_at: string
  updated_at?: string
}

export interface ChecklisteEintrag {
  id: string
  checklist_id: string
  kategorie_id: string
  text: string
  reihenfolge: number
  erledigt: boolean
  created_at: string
  updated_at?: string
}

export interface ChecklisteMitStruktur extends Checkliste {
  kategorien: (ChecklisteKategorie & { eintraege: ChecklisteEintrag[] })[]
}

/** Tools: Optimierungen-Backlog (Ideen, geplante Anpassungen) — Admin only */
export type OptimierungStatus =
  | 'idee'
  | 'geplant'
  | 'in_arbeit'
  | 'erledigt'
  | 'verworfen'

export type OptimierungPrioritaet = 'niedrig' | 'mittel' | 'hoch'

export type OptimierungBereich = 'ausstattung' | 'sonstiges'

export type OptimierungZeitfenster =
  | 'vor_saison'
  | 'waehrend_urlaub'
  | 'nach_saison'
  | 'winter'
  | 'jederzeit'

export interface Optimierung {
  id: string
  titel: string
  notiz: string | null
  bereich: OptimierungBereich
  status: OptimierungStatus
  prioritaet: OptimierungPrioritaet | null
  zeitfenster: OptimierungZeitfenster | null
  zeit_jahr: number | null
  zeit_notiz: string | null
  /** Chip: naechster_urlaub | saisonstart | irgendwann */
  faelligkeit_modus: 'naechster_urlaub' | 'saisonstart' | 'irgendwann' | null
  /** Berechnetes Fälligkeitsdatum YYYY-MM-DD (null bei irgendwann / ohne Urlaub) */
  faellig_am: string | null
  /** Bezugstag für Saisonstart-Berechnung (wann Modus gesetzt wurde) */
  faelligkeit_bezug_am: string | null
  reihenfolge: number
  created_at: string
  updated_at?: string
  links?: OptimierungLink[]
  foto_count?: number
  cover_foto_id?: string | null
}

export interface OptimierungLink {
  id: string
  optimierung_id: string
  url: string
  reihenfolge: number
  created_at: string
}

export interface OptimierungFoto {
  id: string
  optimierung_id: string
  sort_index: number
  r2_object_key: string | null
  content_type: string | null
  created_at: string
}

export interface CloudflareEnv {
  DB: D1Database
  PACKING_SYNC_DO?: DurableObjectNamespace
  CAMPING_PHOTOS?: R2Bucket
  GOOGLE_MAPS_API_KEY?: string
  NEXT_PUBLIC_GOOGLE_MAPS_API_KEY?: string
  JWT_SECRET?: string
  VAPID_PUBLIC_KEY?: string
  VAPID_PRIVATE_KEY?: string
  VAPID_SUBJECT?: string
  OPENROUTER_API_KEY?: string
  /** Fine-grained PAT für Feedback-Issues (Issues R/W) */
  GITHUB_TOKEN?: string
  /** owner/repo, Default PlhsBeatz/camping-checkliste */
  GITHUB_REPO?: string
}

/**
 * D1 aus OpenNext-/Wrangler-Kontext laden.
 *
 * Unter `next dev` steht die Bindung oft erst nach `getCloudflareContext({ async: true })`
 * zur Verfügung (Wrangler `getPlatformProxy`). Der synchrone Zugriff schlägt dort fehl —
 * daher immer mit `await getDB(...)` in Route Handlers verwenden.
 */
export async function getDB(env?: CloudflareEnv): Promise<D1Database> {
  try {
    const { env: cloudflareEnv } = await getCloudflareContext({ async: true })
    if (cloudflareEnv?.DB) {
      return cloudflareEnv.DB as unknown as D1Database
    }
  } catch {
    /* ohne Worker-Kontext */
  }

  if (env?.DB) {
    return env.DB
  }

  const processEnv = process.env as unknown as CloudflareEnv
  if (processEnv?.DB) {
    return processEnv.DB
  }

  throw new Error(
    'D1 Database binding "DB" not found. Bitte stellen Sie sicher, dass die Datenbank im Cloudflare Dashboard korrekt an den Worker gebunden ist.'
  )
}

export async function getCampingPhotosR2(env?: CloudflareEnv): Promise<R2Bucket | null> {
  try {
    const { env: cloudflareEnv } = await getCloudflareContext({ async: true })
    const b = (cloudflareEnv as CloudflareEnv | undefined)?.CAMPING_PHOTOS
    if (b) return b as R2Bucket
  } catch {
    /* lokal ohne Worker */
  }
  if (env?.CAMPING_PHOTOS) return env.CAMPING_PHOTOS
  const processEnv = process.env as unknown as CloudflareEnv
  return processEnv?.CAMPING_PHOTOS ?? null
}

function mapCampingplatzRow(row: Record<string, unknown>): Campingplatz {
  return {
    id: String(row.id),
    name: String(row.name),
    land: String(row.land),
    bundesland: row.bundesland != null ? String(row.bundesland) : null,
    ort: String(row.ort),
    webseite: row.webseite != null ? String(row.webseite) : null,
    video_link: row.video_link != null ? String(row.video_link) : null,
    platz_typ: String(row.platz_typ) as CampingplatzTyp,
    pros: row.pros ? JSON.parse(String(row.pros)) : [],
    cons: row.cons ? JSON.parse(String(row.cons)) : [],
    adresse: row.adresse != null ? String(row.adresse) : null,
    lat: row.lat != null ? Number(row.lat) : null,
    lng: row.lng != null ? Number(row.lng) : null,
    photo_name: row.photo_name != null ? String(row.photo_name) : null,
    is_archived: !!(row.is_archived ?? 0),
    aufwunschliste:
      row.aufwunschliste === undefined || row.aufwunschliste === null
        ? true
        : !!(row.aufwunschliste ?? 0),
    top_favorit: !!(row.top_favorit ?? 0),
    platzplan_url: row.platzplan_url != null ? String(row.platzplan_url) : null,
    platzplan_url_vorlage:
      row.platzplan_url_vorlage != null ? String(row.platzplan_url_vorlage) : null,
    platzplan_hinweis:
      row.platzplan_hinweis != null ? String(row.platzplan_hinweis) : null,
    google_place_id: row.google_place_id != null ? String(row.google_place_id) : null,
    telefon: row.telefon != null ? String(row.telefon) : null,
    oeffnungszeiten: row.oeffnungszeiten != null ? String(row.oeffnungszeiten) : null,
    daten_geprueft_am:
      row.daten_geprueft_am != null && String(row.daten_geprueft_am).trim() !== ''
        ? String(row.daten_geprueft_am)
        : null,
    created_at: String(row.created_at || ''),
    updated_at: row.updated_at != null ? String(row.updated_at) : undefined,
    cover_foto_id:
      row.cover_foto_id != null && String(row.cover_foto_id) !== ''
        ? String(row.cover_foto_id)
        : null,
    cover_r2_object_key:
      row.cover_r2_object_key != null && String(row.cover_r2_object_key) !== ''
        ? String(row.cover_r2_object_key)
        : null,
    cover_google_photo_name:
      row.cover_google_photo_name != null && String(row.cover_google_photo_name) !== ''
        ? String(row.cover_google_photo_name)
        : null,
  }
}

function mapCampingplatzFotoRow(row: Record<string, unknown>): CampingplatzFoto {
  return {
    id: String(row.id),
    campingplatz_id: String(row.campingplatz_id),
    sort_index: Number(row.sort_index ?? 0),
    is_cover: !!(row.is_cover ?? 0),
    source: row.source === 'upload' ? 'upload' : 'google',
    google_photo_name: row.google_photo_name != null ? String(row.google_photo_name) : null,
    r2_object_key: row.r2_object_key != null ? String(row.r2_object_key) : null,
    content_type: row.content_type != null ? String(row.content_type) : 'image/jpeg',
    google_attributions_json:
      row.google_attributions_json != null ? String(row.google_attributions_json) : null,
    created_at: String(row.created_at || ''),
  }
}

/**
 * Initialisiert die Datenbank mit dem Schema (falls nicht vorhanden)
 * Hinweis: In Cloudflare Pages sollte dies idealerweise über Wrangler Migrations geschehen.
 */
export async function initializeDatabase(db: D1Database): Promise<void> {
  try {
    // Wir prüfen nur auf eine Tabelle, um zu sehen, ob das Schema existiert
    const tables = await db.prepare(
      "SELECT name FROM sqlite_master WHERE type='table' AND name='urlaube'"
    ).all()

    if (tables.results.length === 0) {
      console.log('Database tables not found. Please run wrangler d1 execute with migrations/0001_initial.sql')
    }
  } catch (error) {
    console.error('Database check error:', error)
  }
}

/**
 * Abrufen aller Urlaubsreisen
 * Für Gäste: optional nur Urlaube, in denen der Mitreisende enthalten ist
 */
export async function getVacations(
  db: D1Database,
  mitreisenderIdFilter?: string | null
): Promise<Vacation[]> {
  try {
    if (mitreisenderIdFilter) {
      const result = await db
        .prepare(
          `SELECT u.* FROM urlaube u
           INNER JOIN urlaub_mitreisende um ON u.id = um.urlaub_id
           WHERE um.mitreisender_id = ?
           ORDER BY u.startdatum DESC`
        )
        .bind(mitreisenderIdFilter)
        .all<Vacation>()
      return result.results || []
    }
    const result = await db.prepare('SELECT * FROM urlaube ORDER BY startdatum DESC').all<Vacation>()
    return result.results || []
  } catch (error) {
    console.error('Error fetching vacations:', error)
    return []
  }
}

/**
 * Abrufen einer einzelnen Urlaubsreise
 */
export async function getVacation(db: D1Database, id: string): Promise<Vacation | null> {
  try {
    const result = await db.prepare('SELECT * FROM urlaube WHERE id = ?').bind(id).first<Vacation>()
    return result || null
  } catch (error) {
    console.error('Error fetching vacation:', error)
    return null
  }
}

/**
 * Erstellen einer neuen Urlaubsreise
 */
export async function createVacation(
  db: D1Database,
  vacation: { 
    titel: string
    startdatum: string
    abfahrtdatum?: string | null
    enddatum: string
    reiseziel_name: string
    reiseziel_adresse?: string | null
    land_region?: string | null
    packliste_default_ansicht?: 'packliste' | 'alles' | null
  }
): Promise<Vacation | null> {
  try {
    const id = crypto.randomUUID()
    const defaultAnsicht = vacation.packliste_default_ansicht === 'alles' ? 'alles' : 'packliste'
    await db
      .prepare(
        'INSERT INTO urlaube (id, titel, startdatum, abfahrtdatum, enddatum, reiseziel_name, reiseziel_adresse, land_region, packliste_default_ansicht) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
      )
      .bind(
        id, 
        vacation.titel, 
        vacation.startdatum, 
        vacation.abfahrtdatum || null,
        vacation.enddatum, 
        vacation.reiseziel_name,
        vacation.reiseziel_adresse || null,
        vacation.land_region || null,
        defaultAnsicht
      )
      .run()

    // Auch eine Packliste für diesen Urlaub erstellen
    const packlisteId = crypto.randomUUID()
    await db.prepare('INSERT INTO packlisten (id, urlaub_id) VALUES (?, ?)').bind(packlisteId, id).run()

    await ensureVacationTransportDefaults(
      db,
      id,
      vacation.startdatum,
      vacation.abfahrtdatum
    )

    return getVacation(db, id)
  } catch (error) {
    console.error('Error creating vacation:', error)
    return null
  }
}

/**
 * Aktualisieren einer Urlaubsreise
 */
export async function updateVacation(
  db: D1Database,
  id: string,
  updates: { 
    titel?: string
    startdatum?: string
    abfahrtdatum?: string | null
    enddatum?: string
    reiseziel_name?: string
    reiseziel_adresse?: string | null
    land_region?: string | null
    packliste_default_ansicht?: 'packliste' | 'alles' | null
  }
): Promise<Vacation | null> {
  try {
    const fields: string[] = []
    const values: (string | number | null)[] = []

    if (updates.titel !== undefined) {
      fields.push('titel = ?')
      values.push(updates.titel)
    }
    if (updates.startdatum !== undefined) {
      fields.push('startdatum = ?')
      values.push(updates.startdatum)
    }
    if (updates.abfahrtdatum !== undefined) {
      fields.push('abfahrtdatum = ?')
      values.push(updates.abfahrtdatum)
    }
    if (updates.enddatum !== undefined) {
      fields.push('enddatum = ?')
      values.push(updates.enddatum)
    }
    if (updates.reiseziel_name !== undefined) {
      fields.push('reiseziel_name = ?')
      values.push(updates.reiseziel_name)
    }
    if (updates.reiseziel_adresse !== undefined) {
      fields.push('reiseziel_adresse = ?')
      values.push(updates.reiseziel_adresse)
    }
    if (updates.land_region !== undefined) {
      fields.push('land_region = ?')
      values.push(updates.land_region)
    }
    if (updates.packliste_default_ansicht !== undefined) {
      fields.push('packliste_default_ansicht = ?')
      values.push(updates.packliste_default_ansicht === 'alles' ? 'alles' : 'packliste')
    }

    if (fields.length === 0) return getVacation(db, id)

    values.push(id)
    const query = `UPDATE urlaube SET ${fields.join(', ')} WHERE id = ?`
    await db.prepare(query).bind(...values).run()

    return getVacation(db, id)
  } catch (error) {
    console.error('Error updating vacation:', error)
    return null
  }
}

/***
 * Löschen einer Urlaubsreise
 */
export async function deleteVacation(db: D1Database, id: string): Promise<boolean> {
  try {
    // Zuerst alle Packlisten-Einträge löschen
    const packlisten = await db.prepare('SELECT id FROM packlisten WHERE urlaub_id = ?').bind(id).all()
    for (const packliste of packlisten.results || []) {
      await db.prepare('DELETE FROM packlisten_eintraege WHERE packliste_id = ?').bind(packliste.id).run()
    }

    // Dann die Packlisten löschen
    await db.prepare('DELETE FROM packlisten WHERE urlaub_id = ?').bind(id).run()

    // Schließlich den Urlaub löschen
    await db.prepare('DELETE FROM urlaube WHERE id = ?').bind(id).run()

    return true
  } catch (error) {
    console.error('Error deleting vacation:', error)
    return false
  }
}

const d1TableColumnsCache = new WeakMap<D1Database, Map<string, Set<string>>>()

/** PRAGMA-Spaltenliste (gecached), z. B. wenn ältere lokale D1 ohne Migrations-Säule `anzahl` in `packlisten_eintrag_mitreisende`. */
async function getD1TableColumnNames(db: D1Database, table: string): Promise<Set<string>> {
  let m = d1TableColumnsCache.get(db)
  if (!m) {
    m = new Map()
    d1TableColumnsCache.set(db, m)
  }
  const hit = m.get(table)
  if (hit) return hit
  try {
    const r = await db.prepare(`PRAGMA table_info(${table})`).all<{ name: string }>()
    const set = new Set((r.results ?? []).map((x) => x.name).filter(Boolean))
    m.set(table, set)
    return set
  } catch {
    m.set(table, new Set())
    return new Set()
  }
}

/**
 * Abrufen aller Packartikel für eine Urlaubsreise
 * Batch-Loading für Mitreisende via Subquery (nur 1 Parameter – D1-Limit 100)
 */
function parsePauschalGruppenModus(raw: unknown): PauschalGruppenModus {
  const s = raw != null ? String(raw) : 'einmal'
  if (s === 'offen' || s === 'pro_gruppe' || s === 'ausgewaehlte_gruppen') return s
  return 'einmal'
}

async function loadPackingItemGruppenForVacation(
  db: D1Database,
  vacationId: string,
  tempOnly: boolean
): Promise<Map<string, PackingItemGruppe[]>> {
  const map = new Map<string, PackingItemGruppe[]>()
  try {
    const table = tempOnly ? 'packlisten_eintrag_gruppen_temporaer' : 'packlisten_eintrag_gruppen'
    const eintragTable = tempOnly ? 'packlisten_eintraege_temporaer' : 'packlisten_eintraege'
    const joinClause = tempOnly
      ? `JOIN packlisten p ON pe.packliste_id = p.id AND p.urlaub_id = ?`
      : `JOIN packlisten p ON pe.packliste_id = p.id AND p.urlaub_id = ?`

    const q = `
      SELECT peg.id, peg.packlisten_eintrag_id, peg.gruppe_id, mg.name AS gruppe_name,
             peg.gepackt, peg.gepackt_vorgemerkt, peg.gepackt_vorgemerkt_durch, peg.anzahl
      FROM ${table} peg
      JOIN ${eintragTable} pe ON peg.packlisten_eintrag_id = pe.id
      ${joinClause}
      JOIN mitreisenden_gruppe mg ON peg.gruppe_id = mg.id
      ORDER BY peg.packlisten_eintrag_id, mg.name
    `
    const result = await db.prepare(q).bind(vacationId).all<Record<string, unknown>>()
    for (const row of result.results ?? []) {
      const eid = String(row.packlisten_eintrag_id)
      const arr = map.get(eid) ?? []
      arr.push({
        id: String(row.id),
        gruppe_id: String(row.gruppe_id),
        gruppe_name: row.gruppe_name ? String(row.gruppe_name) : undefined,
        gepackt: !!row.gepackt,
        gepackt_vorgemerkt: !!row.gepackt_vorgemerkt,
        gepackt_vorgemerkt_durch: row.gepackt_vorgemerkt_durch as string | null | undefined,
        anzahl: row.anzahl != null ? Number(row.anzahl) : 1,
      })
      map.set(eid, arr)
    }
  } catch {
    /* Tabelle noch nicht migriert */
  }
  return map
}

export interface SetPauschalGruppenInput {
  pauschalGruppenModus: PauschalGruppenModus
  verantwortlicheGruppeId?: string | null
  gruppeIds?: string[]
}

export async function setPauschalGruppenAssignment(
  db: D1Database,
  packlistenEintragId: string,
  input: SetPauschalGruppenInput,
  vacationGruppeIds: string[]
): Promise<boolean> {
  try {
    const temp = await isTemporaryPackingEintrag(db, packlistenEintragId)
    const peTable = temp ? 'packlisten_eintraege_temporaer' : 'packlisten_eintraege'
    const pegTable = temp ? 'packlisten_eintrag_gruppen_temporaer' : 'packlisten_eintrag_gruppen'

    const modus = input.pauschalGruppenModus
    let verantwortliche: string | null = null
    let gruppeIds: string[] = []

    if (modus === 'einmal') {
      verantwortliche = input.verantwortlicheGruppeId ?? null
    } else if (modus === 'pro_gruppe') {
      gruppeIds = [...vacationGruppeIds]
    } else if (modus === 'ausgewaehlte_gruppen') {
      gruppeIds = (input.gruppeIds ?? []).filter((id) => vacationGruppeIds.includes(id))
    }

    await db
      .prepare(
        `UPDATE ${peTable} SET pauschal_gruppen_modus = ?, verantwortliche_gruppe_id = ?, updated_at = datetime('now') WHERE id = ?`
      )
      .bind(modus, verantwortliche, packlistenEintragId)
      .run()

    let itemRow: { gepackt: number; gepackt_vorgemerkt: number; status: string | null } | null = null
    let existingByGruppe = new Map<
      string,
      { gruppe_id: string; gepackt: number; gepackt_vorgemerkt: number }
    >()

    if (modus === 'pro_gruppe' || modus === 'ausgewaehlte_gruppen') {
      itemRow = await db
        .prepare(
          temp
            ? `SELECT pe.gepackt, pe.gepackt_vorgemerkt, CAST(NULL AS TEXT) AS status FROM ${peTable} pe WHERE pe.id = ?`
            : `SELECT pe.gepackt, pe.gepackt_vorgemerkt, ag.status FROM ${peTable} pe LEFT JOIN ausruestungsgegenstaende ag ON pe.gegenstand_id = ag.id WHERE pe.id = ?`
        )
        .bind(packlistenEintragId)
        .first<{ gepackt: number; gepackt_vorgemerkt: number; status: string | null }>()

      const existingRows = await db
        .prepare(
          `SELECT gruppe_id, gepackt, gepackt_vorgemerkt FROM ${pegTable} WHERE packlisten_eintrag_id = ?`
        )
        .bind(packlistenEintragId)
        .all<{ gruppe_id: string; gepackt: number; gepackt_vorgemerkt: number }>()

      existingByGruppe = new Map(
        (existingRows.results ?? []).map((r) => [String(r.gruppe_id), r])
      )
    }

    await db.prepare(`DELETE FROM ${pegTable} WHERE packlisten_eintrag_id = ?`).bind(packlistenEintragId).run()

    if (modus === 'pro_gruppe' || modus === 'ausgewaehlte_gruppen') {
      const inheritPacked = !!itemRow?.gepackt
      const inheritVorgemerkt = !inheritPacked && !!itemRow?.gepackt_vorgemerkt

      for (const gid of gruppeIds) {
        const prev = existingByGruppe.get(gid)
        const gepackt = prev ? !!prev.gepackt : inheritPacked
        const vorgemerkt = prev ? !!prev.gepackt_vorgemerkt : inheritVorgemerkt
        await db
          .prepare(
            `INSERT INTO ${pegTable} (id, packlisten_eintrag_id, gruppe_id, gepackt, gepackt_vorgemerkt, anzahl) VALUES (?, ?, ?, ?, ?, 1)`
          )
          .bind(
            crypto.randomUUID(),
            packlistenEintragId,
            gid,
            gepackt ? 1 : 0,
            vorgemerkt ? 1 : 0
          )
          .run()
      }
    }

    return true
  } catch (error) {
    console.error('Error setPauschalGruppenAssignment:', error)
    return false
  }
}

export async function togglePackingItemForGruppe(
  db: D1Database,
  packlistenEintragId: string,
  gruppeId: string,
  gepackt: boolean
): Promise<boolean> {
  try {
    const temp = await isTemporaryPackingEintrag(db, packlistenEintragId)
    const pegTable = temp ? 'packlisten_eintrag_gruppen_temporaer' : 'packlisten_eintrag_gruppen'

    const existing = await db
      .prepare(`SELECT gepackt FROM ${pegTable} WHERE packlisten_eintrag_id = ? AND gruppe_id = ?`)
      .bind(packlistenEintragId, gruppeId)
      .first<{ gepackt: number }>()

    if (existing) {
      await db
        .prepare(
          `UPDATE ${pegTable} SET gepackt = ?, gepackt_vorgemerkt = 0, updated_at = datetime('now') WHERE packlisten_eintrag_id = ? AND gruppe_id = ?`
        )
        .bind(gepackt ? 1 : 0, packlistenEintragId, gruppeId)
        .run()
    } else {
      await db
        .prepare(
          `INSERT INTO ${pegTable} (id, packlisten_eintrag_id, gruppe_id, gepackt, gepackt_vorgemerkt, anzahl) VALUES (?, ?, ?, ?, 0, 1)`
        )
        .bind(crypto.randomUUID(), packlistenEintragId, gruppeId, gepackt ? 1 : 0)
        .run()
    }
    return true
  } catch (error) {
    console.error('Error togglePackingItemForGruppe:', error)
    return false
  }
}

export async function togglePackingItemVorgemerktForGruppe(
  db: D1Database,
  packlistenEintragId: string,
  gruppeId: string,
  vorgemerkt: boolean,
  durch?: string | null
): Promise<boolean> {
  try {
    const temp = await isTemporaryPackingEintrag(db, packlistenEintragId)
    const pegTable = temp ? 'packlisten_eintrag_gruppen_temporaer' : 'packlisten_eintrag_gruppen'

    const existing = await db
      .prepare(`SELECT gepackt FROM ${pegTable} WHERE packlisten_eintrag_id = ? AND gruppe_id = ?`)
      .bind(packlistenEintragId, gruppeId)
      .first<{ gepackt: number }>()

    if (existing) {
      await db
        .prepare(
          `UPDATE ${pegTable} SET gepackt_vorgemerkt = ?, gepackt_vorgemerkt_durch = ?, updated_at = datetime('now') WHERE packlisten_eintrag_id = ? AND gruppe_id = ?`
        )
        .bind(vorgemerkt ? 1 : 0, durch ?? null, packlistenEintragId, gruppeId)
        .run()
    } else {
      await db
        .prepare(
          `INSERT INTO ${pegTable} (id, packlisten_eintrag_id, gruppe_id, gepackt, gepackt_vorgemerkt, gepackt_vorgemerkt_durch, anzahl) VALUES (?, ?, ?, 0, ?, ?, 1)`
        )
        .bind(crypto.randomUUID(), packlistenEintragId, gruppeId, vorgemerkt ? 1 : 0, durch ?? null)
        .run()
    }
    return true
  } catch (error) {
    console.error('Error togglePackingItemVorgemerktForGruppe:', error)
    return false
  }
}

export async function getPackingItems(db: D1Database, vacationId: string): Promise<PackingItem[]> {
  try {
    /**
     * LEFT JOIN auf Ausrüstung/Kategorien: fehlende `ausruestungsgegenstaende`-Zeilen (z. B. nach
     * Teilimport) würden mit INNER JOIN die gesamte Packliste „leer“ machen, obwohl
     * `packlisten_eintraege` Daten hat.
     * Ausgemusterte Gegenstände, die bereits auf der Liste stehen, bleiben sichtbar.
     * Nur „Fest Installiert“ wird ausgeblendet (fest verbaut, immer dabei).
     */
    const query = `
      SELECT 
        pe.id, pe.packliste_id, pe.gegenstand_id, pe.anzahl, pe.gepackt, pe.gepackt_vorgemerkt, pe.gepackt_vorgemerkt_durch, pe.bemerkung, pe.transport_id,
        pe.pauschal_gruppen_modus, pe.verantwortliche_gruppe_id,
        vg.name AS verantwortliche_gruppe_name,
        CASE WHEN ag.id IS NULL
          THEN '(Gegenstand fehlt in Ausrüstung — Zeile ' || pe.id || ', Ausrüstung ' || pe.gegenstand_id || ')'
          ELSE ag.was END AS was,
        COALESCE(pe.einzelgewicht_override, ag.einzelgewicht) AS einzelgewicht,
        pe.einzelgewicht_override AS einzelgewicht_override,
        ag.einzelgewicht AS ausruestung_einzelgewicht, ag.details AS details,
        COALESCE(ag.mitreisenden_typ, 'pauschal') AS mitreisenden_typ,
        TRIM(COALESCE(ag.status, 'Normal')) AS ausruestung_status,
        ag.ersetzt_durch_id AS ersetzt_durch_id,
        succ.was AS ersetzt_durch_was,
        ag.erst_abreisetag_gepackt AS erst_abreisetag_gepackt,
        COALESCE(k.titel, '—') AS kategorie,
        COALESCE(hk.titel, '—') AS hauptkategorie,
        hk.reihenfolge AS hk_reihenfolge,
        k.reihenfolge AS k_reihenfolge,
        t.name AS transport_name,
        pe.created_at
      FROM packlisten_eintraege pe
      JOIN packlisten p ON pe.packliste_id = p.id
      LEFT JOIN ausruestungsgegenstaende ag ON pe.gegenstand_id = ag.id
      LEFT JOIN ausruestungsgegenstaende succ
        ON succ.id = ag.ersetzt_durch_id
       AND TRIM(COALESCE(succ.status, 'Normal')) IN ('Normal', 'Immer gepackt')
      LEFT JOIN kategorien k ON ag.kategorie_id = k.id
      LEFT JOIN hauptkategorien hk ON k.hauptkategorie_id = hk.id
      LEFT JOIN transportmittel t ON pe.transport_id = t.id
      LEFT JOIN mitreisenden_gruppe vg ON pe.verantwortliche_gruppe_id = vg.id
      WHERE p.urlaub_id = ?
        AND (
          ag.id IS NULL
          OR TRIM(COALESCE(ag.status, 'Normal')) != 'Fest Installiert'
        )
      ORDER BY COALESCE(hk.reihenfolge, 9999), COALESCE(k.reihenfolge, 9999), was
    `
    const result = await db.prepare(query).bind(vacationId).all<Record<string, unknown>>()
    const rows = result.results || []

    const pemCols = await getD1TableColumnNames(db, 'packlisten_eintrag_mitreisende')
    const pemAnzahlSelect = pemCols.has('anzahl') ? 'pem.anzahl' : 'CAST(NULL AS INTEGER) AS anzahl'
    const pemGewichtSelect = pemCols.has('einzelgewicht_override')
      ? 'pem.einzelgewicht_override'
      : 'CAST(NULL AS REAL) AS einzelgewicht_override'

    // Batch: alle Mitreisende für diese Urlaubs-Packliste in einer Query (Subquery, kein IN mit vielen IDs)
    const mitQuery = `
      SELECT pem.packlisten_eintrag_id, pem.mitreisender_id, m.name as mitreisender_name, pem.gepackt, pem.gepackt_vorgemerkt, ${pemAnzahlSelect}, ${pemGewichtSelect}, pem.transport_id as pem_transport_id, t.name as pem_transport_name
      FROM packlisten_eintrag_mitreisende pem
      JOIN mitreisende m ON pem.mitreisender_id = m.id
      LEFT JOIN transportmittel t ON pem.transport_id = t.id
      WHERE pem.packlisten_eintrag_id IN (
        SELECT pe.id FROM packlisten_eintraege pe
        JOIN packlisten p ON pe.packliste_id = p.id
        WHERE p.urlaub_id = ?
      )
      ORDER BY pem.packlisten_eintrag_id, m.name
    `
    const mitResult = await db.prepare(mitQuery).bind(vacationId).all<{
      packlisten_eintrag_id: string
      mitreisender_id: string
      mitreisender_name: string
      gepackt: number
      gepackt_vorgemerkt?: number
      anzahl?: number | null
      einzelgewicht_override?: number | null
      pem_transport_id?: string | null
      pem_transport_name?: string | null
    }>()
    const mitRows = mitResult.results || []
    const mitreisendeByEintrag = new Map<string, Array<{ mitreisender_id: string; mitreisender_name: string; gepackt: boolean; gepackt_vorgemerkt?: boolean; anzahl?: number; einzelgewicht_override?: number | null; transport_id?: string | null; transport_name?: string }>>()
    for (const m of mitRows) {
      const eid = String(m.packlisten_eintrag_id)
      const arr = mitreisendeByEintrag.get(eid) || []
      arr.push({
        mitreisender_id: String(m.mitreisender_id),
        mitreisender_name: String(m.mitreisender_name),
        gepackt: !!m.gepackt,
        gepackt_vorgemerkt: !!m.gepackt_vorgemerkt,
        anzahl: m.anzahl != null ? Number(m.anzahl) : undefined,
        einzelgewicht_override:
          m.einzelgewicht_override != null ? Number(m.einzelgewicht_override) : null,
        transport_id: m.pem_transport_id != null ? String(m.pem_transport_id) : undefined,
        transport_name: m.pem_transport_name != null ? String(m.pem_transport_name) : undefined,
      })
      mitreisendeByEintrag.set(eid, arr)
    }

    const gruppenByEintrag = await loadPackingItemGruppenForVacation(db, vacationId, false)

    const items: PackingItem[] = []
    for (const item of rows) {
      const id = String(item.id)
      const mitreisende = mitreisendeByEintrag.get(id) || []

      items.push({
        id,
        packliste_id: String(item.packliste_id),
        gegenstand_id: String(item.gegenstand_id),
        anzahl: Number(item.anzahl),
        gepackt: !!item.gepackt,
        gepackt_vorgemerkt: !!((item as Record<string, unknown>).gepackt_vorgemerkt),
        gepackt_vorgemerkt_durch: (item as Record<string, unknown>).gepackt_vorgemerkt_durch as string | null | undefined,
        bemerkung: item.bemerkung ? String(item.bemerkung) : null,
        transport_id: item.transport_id ? String(item.transport_id) : undefined,
        transport_name: item.transport_name ? String(item.transport_name) : undefined,
        mitreisenden_typ: String(item.mitreisenden_typ || 'pauschal') as 'pauschal' | 'alle' | 'ausgewaehlte',
        mitreisende,
        was: String(item.was),
        kategorie: String(item.kategorie),
        hauptkategorie: String(item.hauptkategorie),
        details: item.details ? String(item.details) : undefined,
        einzelgewicht:
          item.einzelgewicht != null && Number(item.einzelgewicht) > 0
            ? Number(item.einzelgewicht)
            : undefined,
        einzelgewicht_override:
          (item as Record<string, unknown>).einzelgewicht_override != null
            ? Number((item as Record<string, unknown>).einzelgewicht_override)
            : null,
        ausruestung_einzelgewicht:
          (item as Record<string, unknown>).ausruestung_einzelgewicht != null
            ? Number((item as Record<string, unknown>).ausruestung_einzelgewicht)
            : null,
        status: (() => {
          const raw =
            (item as Record<string, unknown>).ausruestung_status ??
            (item as Record<string, unknown>).status ??
            (item as Record<string, unknown>)['ag.status']
          const s = raw != null ? String(raw).trim() : ''
          return s || 'Normal'
        })(),
        ersetzt_durch_id:
          item.ersetzt_durch_id && item.ersetzt_durch_was
            ? String(item.ersetzt_durch_id)
            : null,
        ersetzt_durch_was: item.ersetzt_durch_was ? String(item.ersetzt_durch_was) : null,
        erst_abreisetag_gepackt: !!((item as Record<string, unknown>).erst_abreisetag_gepackt ?? (item as Record<string, unknown>)['ag.erst_abreisetag_gepackt']),
        created_at: String(item.created_at || ''),
        orderHk: item.hk_reihenfolge != null ? Number(item.hk_reihenfolge) : undefined,
        orderK: item.k_reihenfolge != null ? Number(item.k_reihenfolge) : undefined,
        pauschal_gruppen_modus: parsePauschalGruppenModus(
          (item as Record<string, unknown>).pauschal_gruppen_modus
        ),
        verantwortliche_gruppe_id: (item as Record<string, unknown>).verantwortliche_gruppe_id
          ? String((item as Record<string, unknown>).verantwortliche_gruppe_id)
          : null,
        verantwortliche_gruppe_name: (item as Record<string, unknown>).verantwortliche_gruppe_name
          ? String((item as Record<string, unknown>).verantwortliche_gruppe_name)
          : null,
        gruppen: gruppenByEintrag.get(id) ?? [],
      })
    }

    // Temporäre Einträge (nur diese Packliste, nicht in Ausrüstung)
    const packlisteIdResult = await db.prepare('SELECT id FROM packlisten WHERE urlaub_id = ?').bind(vacationId).first<{ id: string }>()
    const packlisteId = packlisteIdResult?.id
    if (packlisteId) {
      const pemTempCols = await getD1TableColumnNames(db, 'packlisten_eintrag_mitreisende_temporaer')
      const pemTempAnzahlSelect = pemTempCols.has('anzahl') ? 'pem.anzahl' : 'CAST(NULL AS INTEGER) AS anzahl'
      const pemTempGewichtSelect = pemTempCols.has('einzelgewicht_override')
        ? 'pem.einzelgewicht_override'
        : 'CAST(NULL AS REAL) AS einzelgewicht_override'
      // Mitreisende für temporäre Einträge laden (separate Tabelle)
      const tempMitQuery = `
        SELECT pem.packlisten_eintrag_id, pem.mitreisender_id, m.name as mitreisender_name, pem.gepackt, pem.gepackt_vorgemerkt, ${pemTempAnzahlSelect}, ${pemTempGewichtSelect}, pem.transport_id as pem_transport_id, t.name as pem_transport_name
        FROM packlisten_eintrag_mitreisende_temporaer pem
        JOIN mitreisende m ON pem.mitreisender_id = m.id
        LEFT JOIN transportmittel t ON pem.transport_id = t.id
        WHERE pem.packlisten_eintrag_id IN (
          SELECT pet.id FROM packlisten_eintraege_temporaer pet
          WHERE pet.packliste_id = ?
        )
        ORDER BY pem.packlisten_eintrag_id, m.name
      `
      const tempMitResult = await db.prepare(tempMitQuery).bind(packlisteId).all<{
        packlisten_eintrag_id: string
        mitreisender_id: string
        mitreisender_name: string
        gepackt: number
        gepackt_vorgemerkt?: number
        anzahl?: number | null
        einzelgewicht_override?: number | null
        pem_transport_id?: string | null
        pem_transport_name?: string | null
      }>()
      const tempMitRows = tempMitResult.results || []
      const tempMitreisendeByEintrag = new Map<
        string,
        Array<{
          mitreisender_id: string
          mitreisender_name: string
          gepackt: boolean
          gepackt_vorgemerkt?: boolean
          anzahl?: number
          einzelgewicht_override?: number | null
          transport_id?: string | null
          transport_name?: string
        }>
      >()
      for (const m of tempMitRows) {
        const eid = String(m.packlisten_eintrag_id)
        const arr = tempMitreisendeByEintrag.get(eid) || []
        arr.push({
          mitreisender_id: String(m.mitreisender_id),
          mitreisender_name: String(m.mitreisender_name),
          gepackt: !!m.gepackt,
          gepackt_vorgemerkt: !!m.gepackt_vorgemerkt,
          anzahl: m.anzahl != null ? Number(m.anzahl) : undefined,
          einzelgewicht_override:
            m.einzelgewicht_override != null ? Number(m.einzelgewicht_override) : null,
          transport_id: m.pem_transport_id != null ? String(m.pem_transport_id) : undefined,
          transport_name: m.pem_transport_name != null ? String(m.pem_transport_name) : undefined,
        })
        tempMitreisendeByEintrag.set(eid, arr)
      }

      const tempQuery = `
        SELECT pet.id, pet.packliste_id, pet.was, pet.kategorie_id, pet.anzahl, pet.gepackt, pet.gepackt_vorgemerkt, pet.gepackt_vorgemerkt_durch, pet.bemerkung, pet.transport_id,
               pet.einzelgewicht, pet.pauschal_gruppen_modus, pet.verantwortliche_gruppe_id,
               vg.name AS verantwortliche_gruppe_name,
               k.titel as kategorie, hk.titel as hauptkategorie, hk.reihenfolge as hk_reihenfolge, k.reihenfolge as k_reihenfolge,
               t.name as transport_name, pet.created_at
        FROM packlisten_eintraege_temporaer pet
        JOIN kategorien k ON pet.kategorie_id = k.id
        JOIN hauptkategorien hk ON k.hauptkategorie_id = hk.id
        LEFT JOIN transportmittel t ON pet.transport_id = t.id
        LEFT JOIN mitreisenden_gruppe vg ON pet.verantwortliche_gruppe_id = vg.id
        WHERE pet.packliste_id = ?
        ORDER BY hk.reihenfolge, k.reihenfolge, pet.was
      `
      const tempResult = await db.prepare(tempQuery).bind(packlisteId).all<Record<string, unknown>>()
      const tempRows = tempResult.results || []
      const tempGruppenByEintrag = await loadPackingItemGruppenForVacation(db, vacationId, true)
      for (const row of tempRows) {
        const eid = String(row.id)
        const tempMit = tempMitreisendeByEintrag.get(eid) || []
        items.push({
          id: eid,
          packliste_id: String(row.packliste_id),
          gegenstand_id: '',
          anzahl: Number(row.anzahl),
          gepackt: !!row.gepackt,
          gepackt_vorgemerkt: !!((row as Record<string, unknown>).gepackt_vorgemerkt),
          gepackt_vorgemerkt_durch: (row as Record<string, unknown>).gepackt_vorgemerkt_durch as string | null | undefined,
          bemerkung: row.bemerkung ? String(row.bemerkung) : null,
          transport_id: row.transport_id ? String(row.transport_id) : undefined,
          transport_name: row.transport_name ? String(row.transport_name) : undefined,
          mitreisenden_typ: tempMit.length > 0 ? 'ausgewaehlte' : 'pauschal',
          mitreisende: tempMit,
          was: String(row.was),
          kategorie_id: row.kategorie_id != null ? String(row.kategorie_id) : undefined,
          kategorie: String(row.kategorie),
          hauptkategorie: String(row.hauptkategorie),
          einzelgewicht: row.einzelgewicht != null && Number(row.einzelgewicht) > 0 ? Number(row.einzelgewicht) : undefined,
          created_at: String(row.created_at || ''),
          is_temporaer: true,
          orderHk: row.hk_reihenfolge != null ? Number(row.hk_reihenfolge) : undefined,
          orderK: row.k_reihenfolge != null ? Number(row.k_reihenfolge) : undefined,
          pauschal_gruppen_modus: parsePauschalGruppenModus(
            (row as Record<string, unknown>).pauschal_gruppen_modus
          ),
          verantwortliche_gruppe_id: row.verantwortliche_gruppe_id
            ? String(row.verantwortliche_gruppe_id)
            : null,
          verantwortliche_gruppe_name: row.verantwortliche_gruppe_name
            ? String(row.verantwortliche_gruppe_name)
            : null,
          gruppen: tempGruppenByEintrag.get(eid) ?? [],
        })
      }
    }

    items.sort((a, b) => {
      const hkA = a.orderHk ?? 999
      const hkB = b.orderHk ?? 999
      if (hkA !== hkB) return hkA - hkB
      const kA = a.orderK ?? 999
      const kB = b.orderK ?? 999
      if (kA !== kB) return kA - kB
      return a.was.localeCompare(b.was)
    })

    return items
  } catch (error) {
    console.error('getPackingItems failed for vacationId=', vacationId, error)
    return []
  }
}

/**
 * Hub/Attention: nur Felder für Packfortschritt und Vorgemerkt-Zählung.
 * Ohne Gewichte, Details, Transport-Joins, Sortierung und Schema-PRAGMA.
 */
export async function getPackingItemsForHub(
  db: D1Database,
  vacationId: string
): Promise<PackingItem[]> {
  try {
    const query = `
      SELECT
        pe.id, pe.packliste_id, pe.gegenstand_id, pe.gepackt, pe.gepackt_vorgemerkt,
        pe.pauschal_gruppen_modus,
        CASE WHEN ag.id IS NULL
          THEN '(Gegenstand fehlt in Ausrüstung — Zeile ' || pe.id || ', Ausrüstung ' || pe.gegenstand_id || ')'
          ELSE ag.was END AS was,
        COALESCE(ag.mitreisenden_typ, 'pauschal') AS mitreisenden_typ,
        TRIM(COALESCE(ag.status, 'Normal')) AS ausruestung_status,
        ag.erst_abreisetag_gepackt AS erst_abreisetag_gepackt,
        COALESCE(hk.titel, '—') AS hauptkategorie
      FROM packlisten_eintraege pe
      JOIN packlisten p ON pe.packliste_id = p.id
      LEFT JOIN ausruestungsgegenstaende ag ON pe.gegenstand_id = ag.id
      LEFT JOIN kategorien k ON ag.kategorie_id = k.id
      LEFT JOIN hauptkategorien hk ON k.hauptkategorie_id = hk.id
      WHERE p.urlaub_id = ?
        AND (
          ag.id IS NULL
          OR TRIM(COALESCE(ag.status, 'Normal')) != 'Fest Installiert'
        )
    `
    const result = await db.prepare(query).bind(vacationId).all<Record<string, unknown>>()
    const rows = result.results || []

    const mitQuery = `
      SELECT pem.packlisten_eintrag_id, pem.mitreisender_id, m.name as mitreisender_name,
             pem.gepackt, pem.gepackt_vorgemerkt
      FROM packlisten_eintrag_mitreisende pem
      JOIN mitreisende m ON pem.mitreisender_id = m.id
      WHERE pem.packlisten_eintrag_id IN (
        SELECT pe.id FROM packlisten_eintraege pe
        JOIN packlisten p ON pe.packliste_id = p.id
        WHERE p.urlaub_id = ?
      )
    `
    const mitResult = await db.prepare(mitQuery).bind(vacationId).all<{
      packlisten_eintrag_id: string
      mitreisender_id: string
      mitreisender_name: string
      gepackt: number
      gepackt_vorgemerkt?: number
    }>()
    const mitreisendeByEintrag = new Map<string, PackingItem['mitreisende']>()
    for (const m of mitResult.results || []) {
      const eid = String(m.packlisten_eintrag_id)
      const arr = mitreisendeByEintrag.get(eid) || []
      arr.push({
        mitreisender_id: String(m.mitreisender_id),
        mitreisender_name: String(m.mitreisender_name),
        gepackt: !!m.gepackt,
        gepackt_vorgemerkt: !!m.gepackt_vorgemerkt,
      })
      mitreisendeByEintrag.set(eid, arr)
    }

    const gruppenByEintrag = await loadPackingItemGruppenForVacation(db, vacationId, false)

    const items: PackingItem[] = []
    for (const item of rows) {
      const id = String(item.id)
      items.push({
        id,
        packliste_id: String(item.packliste_id),
        gegenstand_id: String(item.gegenstand_id),
        anzahl: 1,
        gepackt: !!item.gepackt,
        gepackt_vorgemerkt: !!item.gepackt_vorgemerkt,
        mitreisenden_typ: String(item.mitreisenden_typ || 'pauschal') as PackingItem['mitreisenden_typ'],
        mitreisende: mitreisendeByEintrag.get(id) || [],
        was: String(item.was),
        kategorie: '',
        hauptkategorie: String(item.hauptkategorie),
        status: (() => {
          const raw =
            (item as Record<string, unknown>).ausruestung_status ??
            (item as Record<string, unknown>).status
          const s = raw != null ? String(raw).trim() : ''
          return s || 'Normal'
        })(),
        erst_abreisetag_gepackt: !!item.erst_abreisetag_gepackt,
        created_at: '',
        pauschal_gruppen_modus: parsePauschalGruppenModus(item.pauschal_gruppen_modus),
        gruppen: gruppenByEintrag.get(id) ?? [],
      })
    }

    const packlisteIdResult = await db
      .prepare('SELECT id FROM packlisten WHERE urlaub_id = ?')
      .bind(vacationId)
      .first<{ id: string }>()
    const packlisteId = packlisteIdResult?.id
    if (packlisteId) {
      const tempMitQuery = `
        SELECT pem.packlisten_eintrag_id, pem.mitreisender_id, m.name as mitreisender_name,
               pem.gepackt, pem.gepackt_vorgemerkt
        FROM packlisten_eintrag_mitreisende_temporaer pem
        JOIN mitreisende m ON pem.mitreisender_id = m.id
        WHERE pem.packlisten_eintrag_id IN (
          SELECT pet.id FROM packlisten_eintraege_temporaer pet
          WHERE pet.packliste_id = ?
        )
      `
      const tempMitResult = await db.prepare(tempMitQuery).bind(packlisteId).all<{
        packlisten_eintrag_id: string
        mitreisender_id: string
        mitreisender_name: string
        gepackt: number
        gepackt_vorgemerkt?: number
      }>()
      const tempMitreisendeByEintrag = new Map<string, PackingItem['mitreisende']>()
      for (const m of tempMitResult.results || []) {
        const eid = String(m.packlisten_eintrag_id)
        const arr = tempMitreisendeByEintrag.get(eid) || []
        arr.push({
          mitreisender_id: String(m.mitreisender_id),
          mitreisender_name: String(m.mitreisender_name),
          gepackt: !!m.gepackt,
          gepackt_vorgemerkt: !!m.gepackt_vorgemerkt,
        })
        tempMitreisendeByEintrag.set(eid, arr)
      }

      const tempQuery = `
        SELECT pet.id, pet.packliste_id, pet.was, pet.gepackt, pet.gepackt_vorgemerkt,
               pet.pauschal_gruppen_modus, hk.titel as hauptkategorie
        FROM packlisten_eintraege_temporaer pet
        JOIN kategorien k ON pet.kategorie_id = k.id
        JOIN hauptkategorien hk ON k.hauptkategorie_id = hk.id
        WHERE pet.packliste_id = ?
      `
      const tempResult = await db.prepare(tempQuery).bind(packlisteId).all<Record<string, unknown>>()
      const tempGruppenByEintrag = await loadPackingItemGruppenForVacation(db, vacationId, true)
      for (const row of tempResult.results || []) {
        const eid = String(row.id)
        const tempMit = tempMitreisendeByEintrag.get(eid) || []
        items.push({
          id: eid,
          packliste_id: String(row.packliste_id),
          gegenstand_id: '',
          anzahl: 1,
          gepackt: !!row.gepackt,
          gepackt_vorgemerkt: !!row.gepackt_vorgemerkt,
          mitreisenden_typ: tempMit.length > 0 ? 'ausgewaehlte' : 'pauschal',
          mitreisende: tempMit,
          was: String(row.was),
          kategorie: '',
          hauptkategorie: String(row.hauptkategorie),
          created_at: '',
          is_temporaer: true,
          pauschal_gruppen_modus: parsePauschalGruppenModus(row.pauschal_gruppen_modus),
          gruppen: tempGruppenByEintrag.get(eid) ?? [],
        })
      }
    }

    return items
  } catch (error) {
    console.error('getPackingItemsForHub failed for vacationId=', vacationId, error)
    return []
  }
}

/**
 * Nur Ausrüstungs-IDs der Packliste – für Verbrauch-Relevanz ohne Hub-Volljoin.
 */
export async function getPackingGegenstandIdsForVacation(
  db: D1Database,
  vacationId: string
): Promise<string[]> {
  try {
    const res = await db
      .prepare(
        `SELECT DISTINCT pe.gegenstand_id AS gegenstand_id
         FROM packlisten_eintraege pe
         JOIN packlisten p ON pe.packliste_id = p.id
         WHERE p.urlaub_id = ?
           AND pe.gegenstand_id IS NOT NULL
           AND TRIM(pe.gegenstand_id) != ''`
      )
      .bind(vacationId)
      .all<{ gegenstand_id: string }>()
    return (res.results || []).map((r) => String(r.gegenstand_id))
  } catch (error) {
    console.error('getPackingGegenstandIdsForVacation failed for vacationId=', vacationId, error)
    return []
  }
}

/**
 * Vorgemerk-Status eines Pauschal-Eintrags (für Kind-Berechtigung: nur eigene Vormerkung entfernen)
 */
export async function getPackingItemPauschalVorgemerkt(
  db: D1Database,
  id: string
): Promise<{ gepackt_vorgemerkt: boolean; gepackt_vorgemerkt_durch: string | null } | null> {
  let row = await db
    .prepare('SELECT gepackt_vorgemerkt, gepackt_vorgemerkt_durch FROM packlisten_eintraege WHERE id = ?')
    .bind(id)
    .first<{ gepackt_vorgemerkt: number; gepackt_vorgemerkt_durch: string | null }>()
  if (!row) {
    row = await db
      .prepare('SELECT gepackt_vorgemerkt, gepackt_vorgemerkt_durch FROM packlisten_eintraege_temporaer WHERE id = ?')
      .bind(id)
      .first<{ gepackt_vorgemerkt: number; gepackt_vorgemerkt_durch: string | null }>()
  }
  if (!row) return null
  return {
    gepackt_vorgemerkt: !!row.gepackt_vorgemerkt,
    gepackt_vorgemerkt_durch: row.gepackt_vorgemerkt_durch,
  }
}

/**
 * Aktualisieren eines Packartikels
 */
export async function updatePackingItem(
  db: D1Database,
  id: string,
  updates: {
    gepackt?: boolean
    gepackt_vorgemerkt?: boolean
    gepackt_vorgemerkt_durch?: string | null
    anzahl?: number
    bemerkung?: string | null
    transport_id?: string | null
    /** Gegenstand durch Nachfolger ersetzen (normale Packlisten-Einträge). */
    gegenstand_id?: string
    /** Nur für `packlisten_eintraege_temporaer` (Freitext-Bezeichnung). */
    was?: string | null
    /** Nur für temporäre Einträge. */
    kategorie_id?: string | null
  }
): Promise<boolean> {
  try {
    const fields: string[] = []
    const values: (string | number | null)[] = []

    if (updates.gepackt !== undefined) {
      fields.push('gepackt = ?')
      values.push(updates.gepackt ? 1 : 0)
    }
    if (updates.gepackt_vorgemerkt !== undefined) {
      fields.push('gepackt_vorgemerkt = ?')
      values.push(updates.gepackt_vorgemerkt ? 1 : 0)
    }
    if (updates.gepackt_vorgemerkt_durch !== undefined) {
      fields.push('gepackt_vorgemerkt_durch = ?')
      values.push(updates.gepackt_vorgemerkt_durch || null)
    }
    if (updates.anzahl !== undefined) {
      fields.push('anzahl = ?')
      values.push(updates.anzahl)
    }
    if (updates.bemerkung !== undefined) {
      fields.push('bemerkung = ?')
      values.push(updates.bemerkung || '')
    }
    if (updates.transport_id !== undefined) {
      fields.push('transport_id = ?')
      values.push(updates.transport_id || null)
    }
    if (updates.gegenstand_id !== undefined) {
      fields.push('gegenstand_id = ?')
      values.push(updates.gegenstand_id)
    }

    if (fields.length > 0) {
      values.push(id)
      const query = `UPDATE packlisten_eintraege SET ${fields.join(', ')}, updated_at = datetime('now') WHERE id = ?`
      const r = await db.prepare(query).bind(...values).run()
      if (r.meta.changes > 0) return true
    }

    // Temporärer Eintrag: gleiche Felder (gepackt, gepackt_vorgemerkt, anzahl, bemerkung, transport_id) plus was
    const tempFields: string[] = []
    const tempValues: (string | number | null)[] = []
    if (updates.gepackt !== undefined) {
      tempFields.push('gepackt = ?')
      tempValues.push(updates.gepackt ? 1 : 0)
    }
    if (updates.gepackt_vorgemerkt !== undefined) {
      tempFields.push('gepackt_vorgemerkt = ?')
      tempValues.push(updates.gepackt_vorgemerkt ? 1 : 0)
    }
    if (updates.gepackt_vorgemerkt_durch !== undefined) {
      tempFields.push('gepackt_vorgemerkt_durch = ?')
      tempValues.push(updates.gepackt_vorgemerkt_durch || null)
    }
    if (updates.anzahl !== undefined) {
      tempFields.push('anzahl = ?')
      tempValues.push(updates.anzahl)
    }
    if (updates.bemerkung !== undefined) {
      tempFields.push('bemerkung = ?')
      tempValues.push(updates.bemerkung || '')
    }
    if (updates.transport_id !== undefined) {
      tempFields.push('transport_id = ?')
      tempValues.push(updates.transport_id || null)
    }
    if (updates.was !== undefined) {
      tempFields.push('was = ?')
      tempValues.push(updates.was?.trim() ?? '')
    }
    if (updates.kategorie_id !== undefined) {
      tempFields.push('kategorie_id = ?')
      tempValues.push(updates.kategorie_id || null)
    }
    if (tempFields.length === 0) return true
    tempValues.push(id)
    const tempQuery = `UPDATE packlisten_eintraege_temporaer SET ${tempFields.join(', ')}, updated_at = datetime('now') WHERE id = ?`
    await db.prepare(tempQuery).bind(...tempValues).run()
    return true
  } catch (error) {
    console.error('Error updating packing item:', error)
    return false
  }
}

/**
 * Abrufen aller Ausrüstungsgegenstände
 * Batch-Loading für Links, Standard-Mitreisende (kein N+1)
 */
export async function getEquipmentItems(db: D1Database): Promise<EquipmentItem[]> {
  try {
    const query = `
      SELECT 
        ag.*, 
        k.titel as kategorie_titel,
        hk.titel as hauptkategorie_titel,
        t.name as transport_name
      FROM ausruestungsgegenstaende ag
      JOIN kategorien k ON ag.kategorie_id = k.id
      JOIN hauptkategorien hk ON k.hauptkategorie_id = hk.id
      LEFT JOIN transportmittel t ON ag.transport_id = t.id
      ORDER BY hk.reihenfolge, k.reihenfolge, ag.was
    `
    const itemsResult = await db.prepare(query).all<Record<string, unknown>>()
    const rows = itemsResult.results || []

    // Batch: Alle Links und Standard-Mitreisende in je einer Query laden
    const linksResult = await db
      .prepare('SELECT * FROM ausruestungsgegenstaende_links')
      .all<EquipmentLink>()
    const allLinks = linksResult.results || []
    const linksByGegenstand = new Map<string, EquipmentLink[]>()
    for (const link of allLinks) {
      const gid = String(link.gegenstand_id)
      const existing = linksByGegenstand.get(gid) || []
      existing.push(link)
      linksByGegenstand.set(gid, existing)
    }

    const smResult = await db
      .prepare('SELECT gegenstand_id, mitreisender_id FROM ausruestungsgegenstaende_standard_mitreisende')
      .all<{ gegenstand_id: string; mitreisender_id: string }>()
    const allSm = smResult.results || []
    const smByGegenstand = new Map<string, string[]>()
    for (const row of allSm) {
      const gid = String(row.gegenstand_id)
      const existing = smByGegenstand.get(gid) || []
      existing.push(String(row.mitreisender_id))
      smByGegenstand.set(gid, existing)
    }

    const items: EquipmentItem[] = []
    for (const row of rows) {
      const id = String(row.id)
      const links = linksByGegenstand.get(id) || []
      const standard_mitreisende = smByGegenstand.get(id) || []

      items.push({
        id,
        was: String(row.was),
        kategorie_id: String(row.kategorie_id),
        kategorie_titel: row.kategorie_titel ? String(row.kategorie_titel) : undefined,
        hauptkategorie_titel: row.hauptkategorie_titel ? String(row.hauptkategorie_titel) : undefined,
        transport_id: row.transport_id ? String(row.transport_id) : null,
        transport_name: row.transport_name ? String(row.transport_name) : undefined,
        einzelgewicht: row.einzelgewicht != null ? Number(row.einzelgewicht) : 0,
        standard_anzahl: row.standard_anzahl != null ? Number(row.standard_anzahl) : 1,
        status: String(row.status || 'Normal'),
        details: row.details ? String(row.details) : '',
        is_standard: !!row.is_standard,
        erst_abreisetag_gepackt: !!row.erst_abreisetag_gepackt,
        mitreisenden_typ: String(row.mitreisenden_typ || 'pauschal') as 'pauschal' | 'alle' | 'ausgewaehlte',
        standard_mitreisende,
        in_pauschale_inbegriffen: !!(row.in_pauschale_inbegriffen ?? 0),
        mengenregel: parseRegel(row.mengenregel as string | null | undefined),
        tags: [],
        links,
        created_at: String(row.created_at || ''),
        anschaffungsdatum: optionalCalendarYmd(row.anschaffungsdatum),
        ausgemustert_am: optionalCalendarYmd(row.ausgemustert_am),
        ersetzt_durch_id: row.ersetzt_durch_id ? String(row.ersetzt_durch_id) : null,
      })
    }
    return items
  } catch (error) {
    console.error('Error fetching equipment items:', error)
    return []
  }
}

/**
 * Abrufen eines einzelnen Ausrüstungsgegenstands
 */
export async function getEquipmentItem(db: D1Database, id: string): Promise<EquipmentItem | null> {
  try {
    const query = `
      SELECT 
        ag.*, 
        k.titel as kategorie_titel,
        hk.titel as hauptkategorie_titel,
        t.name as transport_name
      FROM ausruestungsgegenstaende ag
      JOIN kategorien k ON ag.kategorie_id = k.id
      JOIN hauptkategorien hk ON k.hauptkategorie_id = hk.id
      LEFT JOIN transportmittel t ON ag.transport_id = t.id
      WHERE ag.id = ?
    `
    const item = await db.prepare(query).bind(id).first<EquipmentItem & { mengenregel?: string | null }>()
    if (!item) return null
    
    // Fetch links for this equipment item
    const links = await db.prepare(
      'SELECT * FROM ausruestungsgegenstaende_links WHERE gegenstand_id = ?'
    ).bind(id).all<EquipmentLink>()
    
    // Fetch standard mitreisende for this equipment item
    const standardMitreisende = await db.prepare(
      'SELECT mitreisender_id FROM ausruestungsgegenstaende_standard_mitreisende WHERE gegenstand_id = ?'
    ).bind(id).all<{ mitreisender_id: string }>()
    
    return {
      ...item,
      in_pauschale_inbegriffen: !!(item.in_pauschale_inbegriffen ?? 0),
      mengenregel: parseRegel(item.mengenregel as string | null | undefined),
      links: links.results || [],
      standard_mitreisende: standardMitreisende.results?.map((m) => m.mitreisender_id) || [],
      anschaffungsdatum: optionalCalendarYmd(
        (item as EquipmentItem & { anschaffungsdatum?: unknown }).anschaffungsdatum
      ),
      ausgemustert_am: optionalCalendarYmd(
        (item as EquipmentItem & { ausgemustert_am?: unknown }).ausgemustert_am
      ),
      ersetzt_durch_id: item.ersetzt_durch_id ? String(item.ersetzt_durch_id) : null,
    }
  } catch (error) {
    console.error('Error fetching equipment item:', error)
    return null
  }
}

/**
 * Erstellen eines neuen Ausrüstungsgegenstands
 */
export async function createEquipmentItem(
  db: D1Database,
  item: {
    was: string
    kategorie_id: string
    transport_id?: string | null
    einzelgewicht?: number
    standard_anzahl?: number
    status?: string
    details?: string
    is_standard?: boolean
    erst_abreisetag_gepackt?: boolean
    mitreisenden_typ?: 'pauschal' | 'alle' | 'ausgewaehlte'
    standard_mitreisende?: string[]
    in_pauschale_inbegriffen?: boolean
    mengenregel?: MengenRegel | null
    tags?: string[]
    links?: string[]
    anschaffungsdatum?: string | null
    ausgemustert_am?: string | null
    ersetzt_durch_id?: string | null
    /** Optional: Client-ID für Offline-Anlegen (sonst Server-UUID) */
    id?: string
  }
): Promise<EquipmentItem | null> {
  try {
    const id = item.id?.trim() || crypto.randomUUID()
    const status = item.status || 'Normal'
    const anschaffungsdatum = item.anschaffungsdatum
      ? normalizeCalendarDate(item.anschaffungsdatum)
      : null
    const ausgemustertAm =
      status === 'Ausgemustert'
        ? item.ausgemustert_am
          ? normalizeCalendarDate(item.ausgemustert_am)
          : todayInAppTimezone()
        : null
    await db
      .prepare(
        `INSERT INTO ausruestungsgegenstaende 
         (id, was, kategorie_id, transport_id, einzelgewicht, standard_anzahl, status, details, is_standard, erst_abreisetag_gepackt, mitreisenden_typ, in_pauschale_inbegriffen, mengenregel, anschaffungsdatum, ausgemustert_am, ersetzt_durch_id) 
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        id,
        item.was,
        item.kategorie_id,
        item.transport_id || null,
        item.einzelgewicht || 0,
        item.standard_anzahl || 1,
        status,
        item.details || '',
        item.is_standard ? 1 : 0,
        item.erst_abreisetag_gepackt ? 1 : 0,
        item.mitreisenden_typ || 'pauschal',
        item.in_pauschale_inbegriffen ? 1 : 0,
        serializeRegel(item.mengenregel),
        anschaffungsdatum,
        ausgemustertAm,
        item.ersetzt_durch_id || null
      )
      .run()

    // Insert links if provided
    if (item.links && item.links.length > 0) {
      for (const url of item.links) {
        const linkId = crypto.randomUUID()
        await db.prepare(
          'INSERT INTO ausruestungsgegenstaende_links (id, gegenstand_id, url) VALUES (?, ?, ?)'
        ).bind(linkId, id, url).run()
      }
    }

    // Insert standard mitreisende if provided
    if (item.standard_mitreisende && item.standard_mitreisende.length > 0) {
      for (const mitreisenderId of item.standard_mitreisende) {
        await db.prepare(
          'INSERT INTO ausruestungsgegenstaende_standard_mitreisende (gegenstand_id, mitreisender_id) VALUES (?, ?)'
        ).bind(id, mitreisenderId).run()
      }
    }

    // Insert tags if provided
    if (item.tags && item.tags.length > 0) {
      await setTagsForEquipment(db, id, item.tags)
    }

    return getEquipmentItem(db, id)
  } catch (error) {
    console.error('Error creating equipment item:', error)
    return null
  }
}

/**
 * Aktualisieren eines Ausrüstungsgegenstands
 */
export async function updateEquipmentItem(
  db: D1Database,
  id: string,
  updates: {
    was?: string
    kategorie_id?: string
    transport_id?: string | null
    einzelgewicht?: number
    standard_anzahl?: number
    status?: string
    details?: string
    is_standard?: boolean
    erst_abreisetag_gepackt?: boolean
    mitreisenden_typ?: 'pauschal' | 'alle' | 'ausgewaehlte'
    standard_mitreisende?: string[]
    in_pauschale_inbegriffen?: boolean
    mengenregel?: MengenRegel | null
    tags?: string[]
    links?: string[]
    anschaffungsdatum?: string | null
    ausgemustert_am?: string | null
    ersetzt_durch_id?: string | null
  }
): Promise<EquipmentItem | null> {
  try {
    const existing = await getEquipmentItem(db, id)
    const fields: string[] = []
    const values: (string | number | null)[] = []

    if (updates.was !== undefined) {
      fields.push('was = ?')
      values.push(updates.was)
    }
    if (updates.kategorie_id !== undefined) {
      fields.push('kategorie_id = ?')
      values.push(updates.kategorie_id)
    }
    if (updates.transport_id !== undefined) {
      fields.push('transport_id = ?')
      values.push(updates.transport_id)
    }
    if (updates.einzelgewicht !== undefined) {
      fields.push('einzelgewicht = ?')
      values.push(updates.einzelgewicht)
    }
    if (updates.standard_anzahl !== undefined) {
      fields.push('standard_anzahl = ?')
      values.push(updates.standard_anzahl)
    }
    if (updates.status !== undefined) {
      fields.push('status = ?')
      values.push(updates.status)
      if (updates.status === 'Ausgemustert') {
        const nextDate =
          updates.ausgemustert_am !== undefined && updates.ausgemustert_am
            ? normalizeCalendarDate(updates.ausgemustert_am)
            : existing?.status === 'Ausgemustert' && existing.ausgemustert_am
              ? existing.ausgemustert_am
              : todayInAppTimezone()
        fields.push('ausgemustert_am = ?')
        values.push(nextDate)
      } else {
        fields.push('ausgemustert_am = ?')
        values.push(null)
      }
    } else if (updates.ausgemustert_am !== undefined) {
      fields.push('ausgemustert_am = ?')
      values.push(
        updates.ausgemustert_am ? normalizeCalendarDate(updates.ausgemustert_am) : null
      )
    }
    if (updates.anschaffungsdatum !== undefined) {
      fields.push('anschaffungsdatum = ?')
      values.push(
        updates.anschaffungsdatum ? normalizeCalendarDate(updates.anschaffungsdatum) : null
      )
    }
    if (updates.ersetzt_durch_id !== undefined) {
      fields.push('ersetzt_durch_id = ?')
      values.push(updates.ersetzt_durch_id)
    }
    if (updates.details !== undefined) {
      fields.push('details = ?')
      values.push(updates.details)
    }
    if (updates.mitreisenden_typ !== undefined) {
      fields.push('mitreisenden_typ = ?')
      values.push(updates.mitreisenden_typ)
    }
    if (updates.is_standard !== undefined) {
      fields.push('is_standard = ?')
      values.push(updates.is_standard ? 1 : 0)
    }
    if (updates.erst_abreisetag_gepackt !== undefined) {
      fields.push('erst_abreisetag_gepackt = ?')
      values.push(updates.erst_abreisetag_gepackt ? 1 : 0)
    }
    if (updates.in_pauschale_inbegriffen !== undefined) {
      fields.push('in_pauschale_inbegriffen = ?')
      values.push(updates.in_pauschale_inbegriffen ? 1 : 0)
    }
    if (updates.mengenregel !== undefined) {
      fields.push('mengenregel = ?')
      values.push(serializeRegel(updates.mengenregel))
    }

    if (fields.length > 0) {
      values.push(id)
      const query = `UPDATE ausruestungsgegenstaende SET ${fields.join(', ')} WHERE id = ?`
      await db.prepare(query).bind(...values).run()
    }

    // Update links if provided
    if (updates.links !== undefined) {
      // Delete existing links
      await db.prepare('DELETE FROM ausruestungsgegenstaende_links WHERE gegenstand_id = ?').bind(id).run()
      
      // Insert new links
      if (updates.links.length > 0) {
        for (const url of updates.links) {
          const linkId = crypto.randomUUID()
          await db.prepare(
            'INSERT INTO ausruestungsgegenstaende_links (id, gegenstand_id, url) VALUES (?, ?, ?)'
          ).bind(linkId, id, url).run()
        }
      }
    }

    // Update standard mitreisende if provided
    if (updates.standard_mitreisende !== undefined) {
      // Delete existing standard mitreisende
      await db.prepare('DELETE FROM ausruestungsgegenstaende_standard_mitreisende WHERE gegenstand_id = ?').bind(id).run()
      
      // Insert new standard mitreisende
      if (updates.standard_mitreisende.length > 0) {
        for (const mitreisenderId of updates.standard_mitreisende) {
          await db.prepare(
            'INSERT INTO ausruestungsgegenstaende_standard_mitreisende (gegenstand_id, mitreisender_id) VALUES (?, ?)'
          ).bind(id, mitreisenderId).run()
        }
      }
    }

    // Update tags if provided
    if (updates.tags !== undefined) {
      await setTagsForEquipment(db, id, updates.tags)
    }

    return getEquipmentItem(db, id)
  } catch (error) {
    console.error('Error updating equipment item:', error)
    return null
  }
}

/** Packlisten-Vorlagen: alten Gegenstand durch Nachfolger ersetzen. */
export async function replaceEquipmentInVorlagen(
  db: D1Database,
  sourceId: string,
  successorId: string
): Promise<void> {
  const rows = await db
    .prepare('SELECT vorlage_id FROM vorlagen_eintraege WHERE gegenstand_id = ?')
    .bind(sourceId)
    .all<{ vorlage_id: string }>()
  for (const row of rows.results || []) {
    await db
      .prepare('DELETE FROM vorlagen_eintraege WHERE vorlage_id = ? AND gegenstand_id = ?')
      .bind(row.vorlage_id, successorId)
      .run()
  }
  await db
    .prepare('UPDATE vorlagen_eintraege SET gegenstand_id = ? WHERE gegenstand_id = ?')
    .bind(successorId, sourceId)
    .run()
}

/**
 * Packlisten zukünftiger Urlaube: alten Gegenstand durch Nachfolger ersetzen.
 * Beendete Urlaube bleiben unverändert. Gibt die betroffenen Urlaub-IDs zurück.
 */
export async function replaceEquipmentInFuturePacklisten(
  db: D1Database,
  sourceId: string,
  successorId: string
): Promise<string[]> {
  if (!sourceId || !successorId || sourceId === successorId) return []
  const todayYmd = todayInAppTimezone()
  const rows = await db
    .prepare(
      `SELECT pe.id AS eintrag_id, pe.packliste_id, p.urlaub_id,
              u.startdatum, u.abfahrtdatum, u.enddatum
       FROM packlisten_eintraege pe
       INNER JOIN packlisten p ON p.id = pe.packliste_id
       INNER JOIN urlaube u ON u.id = p.urlaub_id
       WHERE pe.gegenstand_id = ?`
    )
    .bind(sourceId)
    .all<{
      eintrag_id: string
      packliste_id: string
      urlaub_id: string
      startdatum: string
      abfahrtdatum: string | null
      enddatum: string | null
    }>()

  const affectedVacationIds: string[] = []
  for (const row of rows.results || []) {
    if (!isFutureVacationForEquipmentReplace(row, todayYmd)) continue
    await db
      .prepare('DELETE FROM packlisten_eintraege WHERE packliste_id = ? AND gegenstand_id = ?')
      .bind(row.packliste_id, successorId)
      .run()
    await db
      .prepare(
        `UPDATE packlisten_eintraege SET gegenstand_id = ?, updated_at = datetime('now') WHERE id = ?`
      )
      .bind(successorId, row.eintrag_id)
      .run()
    affectedVacationIds.push(row.urlaub_id)
  }
  return affectedVacationIds
}

/**
 * Temporäre Packlisteneinträge (gleicher Name + Kategorie) auf zukünftigen Urlauben
 * durch einen neu angelegten Ausrüstungsgegenstand ersetzen.
 * Vergangene Urlaube bleiben unverändert. Gibt betroffene Urlaub-IDs zurück.
 */
export async function replaceTemporaryWithEquipmentInFuturePacklisten(
  db: D1Database,
  was: string,
  kategorieId: string,
  gegenstandId: string
): Promise<string[]> {
  const trimmedWas = was.trim()
  const trimmedKat = kategorieId.trim()
  if (!trimmedWas || !trimmedKat || !gegenstandId.trim()) return []

  const todayYmd = todayInAppTimezone()
  const rows = await db
    .prepare(
      `SELECT pet.id AS eintrag_id, pet.packliste_id, pet.anzahl, pet.bemerkung, pet.transport_id,
              pet.gepackt, pet.gepackt_vorgemerkt, pet.gepackt_vorgemerkt_durch,
              pet.pauschal_gruppen_modus, pet.verantwortliche_gruppe_id,
              p.urlaub_id, u.startdatum, u.abfahrtdatum, u.enddatum
       FROM packlisten_eintraege_temporaer pet
       INNER JOIN packlisten p ON p.id = pet.packliste_id
       INNER JOIN urlaube u ON u.id = p.urlaub_id
       WHERE lower(trim(pet.was)) = lower(?) AND pet.kategorie_id = ?`
    )
    .bind(trimmedWas, trimmedKat)
    .all<{
      eintrag_id: string
      packliste_id: string
      anzahl: number
      bemerkung: string | null
      transport_id: string | null
      gepackt: number
      gepackt_vorgemerkt: number
      gepackt_vorgemerkt_durch: string | null
      pauschal_gruppen_modus: string | null
      verantwortliche_gruppe_id: string | null
      urlaub_id: string
      startdatum: string
      abfahrtdatum: string | null
      enddatum: string | null
    }>()

  const affectedVacationIds: string[] = []
  const seenVacations = new Set<string>()

  for (const row of rows.results || []) {
    if (!isFutureVacationForEquipmentReplace(row, todayYmd)) continue

    const existing = await db
      .prepare(
        'SELECT id FROM packlisten_eintraege WHERE packliste_id = ? AND gegenstand_id = ? LIMIT 1'
      )
      .bind(row.packliste_id, gegenstandId)
      .first<{ id: string }>()

    if (existing) {
      await db
        .prepare('DELETE FROM packlisten_eintraege_temporaer WHERE id = ?')
        .bind(row.eintrag_id)
        .run()
    } else {
      const newId = crypto.randomUUID()
      const modus = row.pauschal_gruppen_modus || 'einmal'
      await db
        .prepare(
          `INSERT INTO packlisten_eintraege
           (id, packliste_id, gegenstand_id, anzahl, gepackt, gepackt_vorgemerkt, gepackt_vorgemerkt_durch,
            bemerkung, transport_id, pauschal_gruppen_modus, verantwortliche_gruppe_id)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          newId,
          row.packliste_id,
          gegenstandId,
          row.anzahl ?? 1,
          row.gepackt ? 1 : 0,
          row.gepackt_vorgemerkt ? 1 : 0,
          row.gepackt_vorgemerkt_durch ?? null,
          row.bemerkung ?? null,
          row.transport_id ?? null,
          modus,
          row.verantwortliche_gruppe_id ?? null
        )
        .run()

      const mitRows = await db
        .prepare(
          `SELECT mitreisender_id, gepackt, gepackt_vorgemerkt, anzahl, transport_id, einzelgewicht_override
           FROM packlisten_eintrag_mitreisende_temporaer
           WHERE packlisten_eintrag_id = ?`
        )
        .bind(row.eintrag_id)
        .all<{
          mitreisender_id: string
          gepackt: number
          gepackt_vorgemerkt: number
          anzahl: number | null
          transport_id: string | null
          einzelgewicht_override: number | null
        }>()

      for (const m of mitRows.results || []) {
        await db
          .prepare(
            `INSERT OR IGNORE INTO packlisten_eintrag_mitreisende
             (packlisten_eintrag_id, mitreisender_id, gepackt, gepackt_vorgemerkt, anzahl, transport_id, einzelgewicht_override)
             VALUES (?, ?, ?, ?, ?, ?, ?)`
          )
          .bind(
            newId,
            m.mitreisender_id,
            m.gepackt ? 1 : 0,
            m.gepackt_vorgemerkt ? 1 : 0,
            m.anzahl ?? null,
            m.transport_id ?? null,
            m.einzelgewicht_override ?? null
          )
          .run()
      }

      const grpRows = await db
        .prepare(
          `SELECT gruppe_id, gepackt, gepackt_vorgemerkt, gepackt_vorgemerkt_durch, anzahl
           FROM packlisten_eintrag_gruppen_temporaer
           WHERE packlisten_eintrag_id = ?`
        )
        .bind(row.eintrag_id)
        .all<{
          gruppe_id: string
          gepackt: number
          gepackt_vorgemerkt: number
          gepackt_vorgemerkt_durch: string | null
          anzahl: number
        }>()

      for (const g of grpRows.results || []) {
        await db
          .prepare(
            `INSERT OR IGNORE INTO packlisten_eintrag_gruppen
             (id, packlisten_eintrag_id, gruppe_id, gepackt, gepackt_vorgemerkt, gepackt_vorgemerkt_durch, anzahl)
             VALUES (?, ?, ?, ?, ?, ?, ?)`
          )
          .bind(
            crypto.randomUUID(),
            newId,
            g.gruppe_id,
            g.gepackt ? 1 : 0,
            g.gepackt_vorgemerkt ? 1 : 0,
            g.gepackt_vorgemerkt_durch ?? null,
            g.anzahl ?? 1
          )
          .run()
      }

      await db
        .prepare('DELETE FROM packlisten_eintraege_temporaer WHERE id = ?')
        .bind(row.eintrag_id)
        .run()
    }

    if (!seenVacations.has(row.urlaub_id)) {
      seenVacations.add(row.urlaub_id)
      affectedVacationIds.push(row.urlaub_id)
    }
  }

  return affectedVacationIds
}

/**
 * Löschen eines Ausrüstungsgegenstands
 */
export async function deleteEquipmentItem(db: D1Database, id: string): Promise<boolean> {
  try {
    // Zuerst alle Packlisten-Einträge für diesen Gegenstand löschen
    await db.prepare('DELETE FROM packlisten_eintraege WHERE gegenstand_id = ?').bind(id).run()

    // Dann den Gegenstand selbst löschen
    await db.prepare('DELETE FROM ausruestungsgegenstaende WHERE id = ?').bind(id).run()

    return true
  } catch (error) {
    console.error('Error deleting equipment item:', error)
    return false
  }
}

/**
 * Abrufen aller Hauptkategorien
 */
export async function getMainCategories(db: D1Database): Promise<MainCategory[]> {
  try {
    const result = await db
      .prepare(
        'SELECT id, titel, reihenfolge, pauschalgewicht, pauschal_pro_person, pauschal_transport_id FROM hauptkategorien ORDER BY reihenfolge'
      )
      .all<MainCategory & { pauschal_pro_person?: number }>()
    return (result.results || []).map((r) => ({
      id: r.id,
      titel: r.titel,
      reihenfolge: r.reihenfolge,
      pauschalgewicht: r.pauschalgewicht,
      pauschal_pro_person: !!(r.pauschal_pro_person ?? 0),
      pauschal_transport_id: r.pauschal_transport_id ?? null
    }))
  } catch (error) {
    console.error('Error fetching main categories:', error)
    return []
  }
}

/**
 * Abrufen aller Kategorien mit ihren Hauptkategorien
 */
export async function getCategoriesWithMainCategories(db: D1Database): Promise<Array<Category & { hauptkategorie_titel: string }>> {
  try {
    const query = `
      SELECT 
        k.id, k.titel, k.hauptkategorie_id, k.reihenfolge,
        k.pauschalgewicht, k.pauschal_pro_person, k.pauschal_transport_id,
        hk.titel as hauptkategorie_titel
      FROM kategorien k
      JOIN hauptkategorien hk ON k.hauptkategorie_id = hk.id
      ORDER BY hk.reihenfolge, k.reihenfolge
    `
    const result = await db.prepare(query).all<Category & { hauptkategorie_titel: string; pauschal_pro_person?: number }>()
    return (result.results || []).map((r) => ({
      ...r,
      pauschal_pro_person: !!(r.pauschal_pro_person ?? 0)
    }))
  } catch (error) {
    console.error('Error fetching categories with main categories:', error)
    return []
  }
}

/**
 * Abrufen aller Transportmittel
 */
interface TransportVehicleRow {
  id: string
  name: string
  icon?: string | null
  zul_gesamtgewicht: number
  eigengewicht: number
  fest_installiert_mitrechnen?: number
  fahrzeugtyp?: string | null
  hersteller?: string | null
  modell?: string | null
  max_stuetzlast?: number | null
  max_traglast?: number | null
  aktiv_von?: string | null
  aktiv_bis?: string | null
  ersetzt_durch_id?: string | null
  traeger_transport_id?: string | null
  gruppe_id?: string | null
  gruppe_name?: string | null
  urlaub_standard?: number | boolean | null
  baujahr?: number | null
  laenge_m?: number | null
  breite_m?: number | null
  laenge_gesamt_m?: number | null
  laenge_aufbau_m?: number | null
  deichsel_im_bild?: number | null
  mass_hinweis?: string | null
  grundriss_json?: string | null
  grundriss_bild_r2_key?: string | null
  grundriss_bild_content_type?: string | null
  created_at: string
}

function normalizeOptionalPositiveMeters(value: number | null | undefined): number | null {
  if (value == null || value === ('' as unknown as number)) return null
  const n = Number(value)
  if (!Number.isFinite(n) || n <= 0 || n > 15) return null
  return Math.round(n * 1000) / 1000
}

function normalizeOptionalBaujahr(value: number | null | undefined): number | null {
  if (value == null) return null
  const n = Math.round(Number(value))
  if (!Number.isFinite(n) || n < 1950 || n > 2100) return null
  return n
}

function normalizeOptionalGrundrissJson(value: string | null | undefined): string | null {
  const raw = typeof value === 'string' ? value.trim() : ''
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed) || parsed.length < 3) return null
    for (const pt of parsed) {
      if (!Array.isArray(pt) || pt.length < 2) return null
      if (!Number.isFinite(Number(pt[0])) || !Number.isFinite(Number(pt[1]))) return null
    }
    return JSON.stringify(parsed)
  } catch {
    return null
  }
}

function mapTransportVehicleRow(row: TransportVehicleRow): TransportVehicle {
  const fahrzeugtyp =
    row.fahrzeugtyp && isFahrzeugtyp(row.fahrzeugtyp)
      ? row.fahrzeugtyp
      : inferFahrzeugtypFromIconOrName(row.icon, row.name)
  return {
    id: row.id,
    name: row.name,
    icon: row.icon ?? null,
    zul_gesamtgewicht: row.zul_gesamtgewicht,
    eigengewicht: row.eigengewicht,
    fest_installiert_mitrechnen: !!(row.fest_installiert_mitrechnen ?? 0),
    fahrzeugtyp,
    hersteller: row.hersteller ?? null,
    modell: row.modell ?? null,
    max_stuetzlast: row.max_stuetzlast != null ? Number(row.max_stuetzlast) : null,
    max_traglast: row.max_traglast != null ? Number(row.max_traglast) : null,
    aktiv_von: row.aktiv_von ?? null,
    aktiv_bis: row.aktiv_bis ?? null,
    ersetzt_durch_id: row.ersetzt_durch_id ?? null,
    traeger_transport_id: row.traeger_transport_id ?? null,
    gruppe_id: row.gruppe_id ?? null,
    gruppe_name: row.gruppe_name ?? null,
    urlaub_standard: !!(row.urlaub_standard ?? 0),
    baujahr: row.baujahr != null ? Number(row.baujahr) : null,
    laenge_m: row.laenge_m != null ? Number(row.laenge_m) : null,
    breite_m: row.breite_m != null ? Number(row.breite_m) : null,
    laenge_gesamt_m: row.laenge_gesamt_m != null ? Number(row.laenge_gesamt_m) : null,
    laenge_aufbau_m: row.laenge_aufbau_m != null ? Number(row.laenge_aufbau_m) : null,
    deichsel_im_bild: row.deichsel_im_bild != null ? Number(row.deichsel_im_bild) : null,
    mass_hinweis: row.mass_hinweis != null ? String(row.mass_hinweis) : null,
    grundriss_json: row.grundriss_json ?? null,
    grundriss_bild_r2_key: row.grundriss_bild_r2_key ?? null,
    grundriss_bild_content_type: row.grundriss_bild_content_type ?? null,
    created_at: row.created_at,
  }
}

function normalizeTransportInput(input: TransportVehicleInput): {
  name: string
  icon: string | null
  zulGesamtgewicht: number
  eigengewicht: number
  festInstalliertMitrechnen: boolean
  fahrzeugtyp: Fahrzeugtyp
  hersteller: string | null
  modell: string | null
  maxStuetzlast: number | null
  maxTraglast: number | null
  aktivVon: string | null
  aktivBis: string | null
  ersetztDurchId: string | null
  traegerTransportId: string | null
  gruppeId: string | null
  urlaubStandard: boolean
  baujahr: number | null
  laengeM: number | null
  breiteM: number | null
  grundrissJson: string | null
} {
  const name = input.name.trim()
  const fahrzeugtyp: Fahrzeugtyp = isFahrzeugtyp(input.fahrzeugtyp)
    ? input.fahrzeugtyp
    : inferFahrzeugtypFromIconOrName(input.icon, name)
  const eigengewicht = Number(input.eigengewicht)
  let zulGesamtgewicht = Number(input.zulGesamtgewicht)
  let maxTraglast =
    input.maxTraglast != null && Number.isFinite(input.maxTraglast) ? Number(input.maxTraglast) : null
  if (isAnbau(fahrzeugtyp)) {
    if (maxTraglast == null || maxTraglast <= 0) {
      maxTraglast = Math.max(zulGesamtgewicht - eigengewicht, 0.01)
    }
    zulGesamtgewicht = zulGesamtgewichtForAnbau(eigengewicht, maxTraglast)
  }
  const icon =
    input.icon?.trim() ||
    iconKeyFromFahrzeugtyp(fahrzeugtyp)
  const traegerTransportId = isAnbau(fahrzeugtyp)
    ? input.traegerTransportId?.trim() || null
    : null
  const gruppeId = input.gruppeId?.trim() || null
  const withGrundriss = supportsGrundriss(fahrzeugtyp)
  return {
    name,
    icon,
    zulGesamtgewicht,
    eigengewicht,
    festInstalliertMitrechnen: !!input.festInstalliertMitrechnen,
    fahrzeugtyp,
    hersteller: input.hersteller?.trim() || null,
    modell: input.modell?.trim() || null,
    maxStuetzlast:
      input.maxStuetzlast != null && Number.isFinite(input.maxStuetzlast) && input.maxStuetzlast > 0
        ? Number(input.maxStuetzlast)
        : null,
    maxTraglast: isAnbau(fahrzeugtyp) ? maxTraglast : null,
    aktivVon: input.aktivVon?.trim().slice(0, 10) || null,
    aktivBis: input.aktivBis?.trim().slice(0, 10) || null,
    ersetztDurchId: input.ersetztDurchId?.trim() || null,
    traegerTransportId,
    gruppeId,
    urlaubStandard: !!input.urlaubStandard,
    baujahr: withGrundriss ? normalizeOptionalBaujahr(input.baujahr) : null,
    laengeM: withGrundriss ? normalizeOptionalPositiveMeters(input.laengeM) : null,
    breiteM: withGrundriss ? normalizeOptionalPositiveMeters(input.breiteM) : null,
    grundrissJson: withGrundriss ? normalizeOptionalGrundrissJson(input.grundrissJson) : null,
  }
}

export async function getTransportVehicles(db: D1Database): Promise<TransportVehicle[]> {
  try {
    const result = await db
      .prepare(
        `SELECT t.*, g.name AS gruppe_name
         FROM transportmittel t
         LEFT JOIN mitreisenden_gruppe g ON g.id = t.gruppe_id
         ORDER BY t.name`
      )
      .all<TransportVehicleRow>()
    return (result.results || []).map(mapTransportVehicleRow)
  } catch (error) {
    console.error('Error fetching transport vehicles:', error)
    return []
  }
}

export async function getTransportVehicleById(
  db: D1Database,
  id: string
): Promise<TransportVehicle | null> {
  try {
    const row = await db
      .prepare(
        `SELECT t.*, g.name AS gruppe_name
         FROM transportmittel t
         LEFT JOIN mitreisenden_gruppe g ON g.id = t.gruppe_id
         WHERE t.id = ?`
      )
      .bind(id)
      .first<TransportVehicleRow>()
    return row ? mapTransportVehicleRow(row) : null
  } catch (error) {
    console.error('Error fetching transport vehicle:', error)
    return null
  }
}

/**
 * Erstellen eines neuen Transportmittels
 */
export async function createTransportVehicle(
  db: D1Database,
  nameOrInput: string | TransportVehicleInput,
  zulGesamtgewicht?: number,
  eigengewicht?: number,
  festInstalliertMitrechnen: boolean = false,
  icon?: string | null
): Promise<string | null> {
  const input: TransportVehicleInput =
    typeof nameOrInput === 'string'
      ? {
          name: nameOrInput,
          zulGesamtgewicht: zulGesamtgewicht ?? 0,
          eigengewicht: eigengewicht ?? 0,
          festInstalliertMitrechnen,
          icon,
        }
      : nameOrInput
  const n = normalizeTransportInput(input)
  const id = crypto.randomUUID()
  try {
    // gruppeId bereits vom Caller geprüft → direkt nutzen; sonst Default-Haushalt
    const gruppeId = n.gruppeId || (await resolveDefaultGruppeId(db, true))
    try {
      await db
        .prepare(
          `INSERT INTO transportmittel (
            id, name, icon, zul_gesamtgewicht, eigengewicht, fest_installiert_mitrechnen,
            fahrzeugtyp, hersteller, modell, max_stuetzlast, max_traglast,
            aktiv_von, aktiv_bis, ersetzt_durch_id, traeger_transport_id, gruppe_id, urlaub_standard,
            baujahr, laenge_m, breite_m, grundriss_json
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          id,
          n.name,
          n.icon,
          n.zulGesamtgewicht,
          n.eigengewicht,
          n.festInstalliertMitrechnen ? 1 : 0,
          n.fahrzeugtyp,
          n.hersteller,
          n.modell,
          n.maxStuetzlast,
          n.maxTraglast,
          n.aktivVon,
          n.aktivBis,
          n.ersetztDurchId,
          n.traegerTransportId,
          gruppeId,
          n.urlaubStandard ? 1 : 0,
          n.baujahr,
          n.laengeM,
          n.breiteM,
          n.grundrissJson
        )
        .run()
      return id
    } catch (error) {
      // Fallback ohne Maße-Spalten (Migration 0068 noch nicht angewendet)
      try {
        await db
          .prepare(
            `INSERT INTO transportmittel (
              id, name, icon, zul_gesamtgewicht, eigengewicht, fest_installiert_mitrechnen,
              fahrzeugtyp, hersteller, modell, max_stuetzlast, max_traglast,
              aktiv_von, aktiv_bis, ersetzt_durch_id, traeger_transport_id, gruppe_id, urlaub_standard
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .bind(
            id,
            n.name,
            n.icon,
            n.zulGesamtgewicht,
            n.eigengewicht,
            n.festInstalliertMitrechnen ? 1 : 0,
            n.fahrzeugtyp,
            n.hersteller,
            n.modell,
            n.maxStuetzlast,
            n.maxTraglast,
            n.aktivVon,
            n.aktivBis,
            n.ersetztDurchId,
            n.traegerTransportId,
            gruppeId,
            n.urlaubStandard ? 1 : 0
          )
          .run()
        return id
      } catch (fallbackError) {
        console.error('Error creating transport vehicle:', fallbackError || error)
        return null
      }
    }
  } catch (error) {
    console.error('Error creating transport vehicle:', error)
    return null
  }
}

/**
 * Aktualisieren eines Transportmittels
 */
export async function updateTransportVehicle(
  db: D1Database,
  id: string,
  nameOrInput: string | TransportVehicleInput,
  zulGesamtgewicht?: number,
  eigengewicht?: number,
  festInstalliertMitrechnen?: boolean,
  icon?: string | null
): Promise<boolean> {
  const input: TransportVehicleInput =
    typeof nameOrInput === 'string'
      ? {
          name: nameOrInput,
          zulGesamtgewicht: zulGesamtgewicht ?? 0,
          eigengewicht: eigengewicht ?? 0,
          festInstalliertMitrechnen,
          icon,
        }
      : nameOrInput
  const n = normalizeTransportInput(input)
  try {
    const gruppeId = n.gruppeId || (await resolveDefaultGruppeId(db, true))
    try {
      await db
        .prepare(
          `UPDATE transportmittel SET
            name = ?, icon = ?, zul_gesamtgewicht = ?, eigengewicht = ?, fest_installiert_mitrechnen = ?,
            fahrzeugtyp = ?, hersteller = ?, modell = ?, max_stuetzlast = ?, max_traglast = ?,
            aktiv_von = ?, aktiv_bis = ?, ersetzt_durch_id = ?, traeger_transport_id = ?, gruppe_id = ?,
            urlaub_standard = ?, baujahr = ?, laenge_m = ?, breite_m = ?, grundriss_json = ?
          WHERE id = ?`
        )
        .bind(
          n.name,
          n.icon,
          n.zulGesamtgewicht,
          n.eigengewicht,
          n.festInstalliertMitrechnen ? 1 : 0,
          n.fahrzeugtyp,
          n.hersteller,
          n.modell,
          n.maxStuetzlast,
          n.maxTraglast,
          n.aktivVon,
          n.aktivBis,
          n.ersetztDurchId,
          n.traegerTransportId,
          gruppeId,
          n.urlaubStandard ? 1 : 0,
          n.baujahr,
          n.laengeM,
          n.breiteM,
          n.grundrissJson,
          id
        )
        .run()
      return true
    } catch {
      await db
        .prepare(
          `UPDATE transportmittel SET
            name = ?, icon = ?, zul_gesamtgewicht = ?, eigengewicht = ?, fest_installiert_mitrechnen = ?,
            fahrzeugtyp = ?, hersteller = ?, modell = ?, max_stuetzlast = ?, max_traglast = ?,
            aktiv_von = ?, aktiv_bis = ?, ersetzt_durch_id = ?, traeger_transport_id = ?, gruppe_id = ?,
            urlaub_standard = ?
          WHERE id = ?`
        )
        .bind(
          n.name,
          n.icon,
          n.zulGesamtgewicht,
          n.eigengewicht,
          n.festInstalliertMitrechnen ? 1 : 0,
          n.fahrzeugtyp,
          n.hersteller,
          n.modell,
          n.maxStuetzlast,
          n.maxTraglast,
          n.aktivVon,
          n.aktivBis,
          n.ersetztDurchId,
          n.traegerTransportId,
          gruppeId,
          n.urlaubStandard ? 1 : 0,
          id
        )
        .run()
      return true
    }
  } catch (error) {
    console.error('Error updating transport vehicle:', error)
    return false
  }
}

/**
 * Löschen eines Transportmittels
 */
export async function deleteTransportVehicle(db: D1Database, id: string): Promise<boolean> {
  try {
    await db.prepare('DELETE FROM transportmittel WHERE id = ?').bind(id).run()
    return true
  } catch (error) {
    console.error('Error deleting transport vehicle:', error)
    return false
  }
}

/**
 * Ob ein Transportmittel bereits referenziert wird (Ausrüstung, Packlisten, Urlaube, …).
 * Entscheidet den Vorschlagswert Inaktivieren vs. Löschen.
 */
export async function isTransportVehicleInUse(
  db: D1Database,
  transportId: string
): Promise<boolean> {
  try {
    const row = await db
      .prepare(
        `SELECT 1 AS ok WHERE EXISTS (
           SELECT 1 FROM ausruestungsgegenstaende WHERE transport_id = ?
         ) OR EXISTS (
           SELECT 1 FROM packlisten_eintraege WHERE transport_id = ?
         ) OR EXISTS (
           SELECT 1 FROM packlisten_eintraege_temporaer WHERE transport_id = ?
         ) OR EXISTS (
           SELECT 1 FROM packlisten_eintrag_mitreisende WHERE transport_id = ?
         ) OR EXISTS (
           SELECT 1 FROM urlaub_transportmittel WHERE transport_id = ?
         ) OR EXISTS (
           SELECT 1 FROM urlaub_mitreisende WHERE transport_id = ?
         ) OR EXISTS (
           SELECT 1 FROM faelligkeiten WHERE transport_id = ?
         ) OR EXISTS (
           SELECT 1 FROM verbrauch_messungen WHERE transport_id = ?
         ) OR EXISTS (
           SELECT 1 FROM transportmittel_festgewicht_manuell WHERE transport_id = ?
         ) OR EXISTS (
           SELECT 1 FROM hauptkategorien WHERE pauschal_transport_id = ?
         ) OR EXISTS (
           SELECT 1 FROM kategorien WHERE pauschal_transport_id = ?
         ) OR EXISTS (
           SELECT 1 FROM transportmittel WHERE traeger_transport_id = ? OR ersetzt_durch_id = ?
         )`
      )
      .bind(
        transportId,
        transportId,
        transportId,
        transportId,
        transportId,
        transportId,
        transportId,
        transportId,
        transportId,
        transportId,
        transportId,
        transportId,
        transportId
      )
      .first<{ ok: number }>()
    return row != null
  } catch (error) {
    console.error('Error checking transport vehicle usage:', error)
    return true
  }
}

/**
 * Ohne Ersatz inaktivieren: aktiv_bis = gestern (ab heute nicht mehr aktiv).
 */
export async function inactivateTransportVehicle(
  db: D1Database,
  id: string,
  asOfDateYmd?: string
): Promise<boolean> {
  try {
    const asOf = (asOfDateYmd ?? todayInAppTimezone()).trim().slice(0, 10)
    if (!asOf) return false
    const bis = dayBeforeYmd(asOf)
    const result = await db
      .prepare('UPDATE transportmittel SET aktiv_bis = ? WHERE id = ?')
      .bind(bis, id)
      .run()
    return (result.meta.changes ?? 0) > 0
  } catch (error) {
    console.error('Error inactivating transport vehicle:', error)
    return false
  }
}

/** Ob das Fahrzeug am heutigen App-Kalendertag aktiv ist. */
export function isTransportVehicleActiveNow(vehicle: {
  aktiv_von?: string | null
  aktiv_bis?: string | null
}): boolean {
  return isTransportActiveOn(vehicle, todayInAppTimezone())
}

/** Transportmittel-IDs eines Urlaubs (Batch). */
export async function getVacationTransportIds(
  db: D1Database,
  vacationId: string
): Promise<string[]> {
  try {
    const result = await db
      .prepare('SELECT transport_id FROM urlaub_transportmittel WHERE urlaub_id = ?')
      .bind(vacationId)
      .all<{ transport_id: string }>()
    return (result.results || []).map((r) => r.transport_id)
  } catch (error) {
    console.error('Error fetching vacation transport ids:', error)
    return []
  }
}

export async function getVacationTransports(
  db: D1Database,
  vacationId: string
): Promise<TransportVehicle[]> {
  try {
    const result = await db
      .prepare(
        `SELECT t.*, g.name AS gruppe_name
         FROM transportmittel t
         INNER JOIN urlaub_transportmittel ut ON ut.transport_id = t.id
         LEFT JOIN mitreisenden_gruppe g ON g.id = t.gruppe_id
         WHERE ut.urlaub_id = ?
         ORDER BY t.name`
      )
      .bind(vacationId)
      .all<TransportVehicleRow>()
    return (result.results || []).map(mapTransportVehicleRow)
  } catch (error) {
    console.error('Error fetching vacation transports:', error)
    return []
  }
}

/** Haushalt-IDs für Urlaubs-Transportfilter (Mitreisende oder Standard-Haushalte). */
export async function getTransportGruppeIdsForVacation(
  db: D1Database,
  vacationId: string
): Promise<string[]> {
  const people = await getMitreisendeForVacation(db, vacationId)
  const fromPeople = [
    ...new Set(people.map((m) => m.gruppe_id).filter((id): id is string => Boolean(id))),
  ]
  if (fromPeople.length > 0) return fromPeople

  const groups = await getMitreisendenGruppen(db)
  const standard = groups.filter((g) => g.urlaub_standard_mitnehmen).map((g) => g.id)
  if (standard.length > 0) return standard
  return groups.length > 0 && groups[0] ? [groups[0].id] : []
}

function sameTransportIdSet(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false
  const set = new Set(a)
  return b.every((id) => set.has(id))
}

/** Entfernt Urlaubs-Fahrzeuge, deren Haushalt nicht mehr geplant ist. */
export async function pruneVacationTransportsToGruppen(
  db: D1Database,
  vacationId: string,
  gruppeIds: string[]
): Promise<void> {
  try {
    if (gruppeIds.length === 0) {
      const current = await getVacationTransportIds(db, vacationId)
      if (current.length === 0) return
      await setVacationTransports(db, vacationId, [])
      return
    }

    const placeholders = gruppeIds.map(() => '?').join(',')
    const result = await db
      .prepare(
        `DELETE FROM urlaub_transportmittel
         WHERE urlaub_id = ?
           AND transport_id IN (
             SELECT t.id FROM transportmittel t
             WHERE t.gruppe_id IS NULL OR t.gruppe_id NOT IN (${placeholders})
           )`
      )
      .bind(vacationId, ...gruppeIds)
      .run()

    const changes = Number(result.meta?.changes ?? 0)
    if (changes > 0) {
      const kept = await getVacationTransportIds(db, vacationId)
      await remapPackingTransportsForVacation(db, vacationId, kept)
    }
  } catch (error) {
    console.error('Error pruning vacation transports:', error)
  }
}

export async function setVacationTransports(
  db: D1Database,
  vacationId: string,
  transportIds: string[]
): Promise<boolean> {
  try {
    const unique = [...new Set(transportIds.filter(Boolean))]
    const current = await getVacationTransportIds(db, vacationId)
    if (sameTransportIdSet(current, unique)) {
      return true
    }

    await db.prepare('DELETE FROM urlaub_transportmittel WHERE urlaub_id = ?').bind(vacationId).run()
    if (unique.length > 0) {
      const stmts = unique.map((tid) =>
        db
          .prepare(
            'INSERT INTO urlaub_transportmittel (urlaub_id, transport_id) VALUES (?, ?)'
          )
          .bind(vacationId, tid)
      )
      await db.batch(stmts)
    }
    await remapPackingTransportsForVacation(db, vacationId, unique)
    return true
  } catch (error) {
    console.error('Error setting vacation transports:', error)
    return false
  }
}

/**
 * Packlisten-Transport aus Stammdaten-ID auf die Urlaubsauswahl abbilden.
 * Ohne Urlaubsauswahl bleibt die Quell-ID unverändert.
 */
export async function resolvePackTransportForVacation(
  db: D1Database,
  vacationId: string,
  sourceTransportId: string | null | undefined
): Promise<string | null> {
  if (sourceTransportId == null || sourceTransportId === '') return null
  const vacationIds = await getVacationTransportIds(db, vacationId)
  if (vacationIds.length === 0) return sourceTransportId
  const vehicles = await getTransportVehicles(db)
  return resolveVacationPackTransportId(sourceTransportId, vacationIds, vehicles)
}

async function resolvePackTransportForPackliste(
  db: D1Database,
  packlisteId: string,
  sourceTransportId: string | null | undefined
): Promise<string | null> {
  if (sourceTransportId == null || sourceTransportId === '') return null
  const row = await db
    .prepare('SELECT urlaub_id FROM packlisten WHERE id = ?')
    .bind(packlisteId)
    .first<{ urlaub_id: string }>()
  if (!row?.urlaub_id) return sourceTransportId
  return resolvePackTransportForVacation(db, row.urlaub_id, sourceTransportId)
}

/**
 * Bestehende Packlisten-Einträge eines Urlaubs an die aktuelle Transportauswahl anpassen.
 * Ändert nur packlisten_* – nicht die Ausrüstungs-Stammdaten.
 */
export async function remapPackingTransportsForVacation(
  db: D1Database,
  vacationId: string,
  transportIds?: string[]
): Promise<void> {
  const packlisteId = await getPacklisteId(db, vacationId)
  if (!packlisteId) return

  const vacIds = transportIds ?? (await getVacationTransportIds(db, vacationId))
  if (vacIds.length === 0) return

  const vehicles = await getTransportVehicles(db)
  const vacSet = new Set(vacIds)

  type TidRow = { id: string; transport_id: string }
  const [normal, temp, pem, pemTemp] = await db.batch([
    db
      .prepare(
        `SELECT id, transport_id FROM packlisten_eintraege
         WHERE packliste_id = ? AND transport_id IS NOT NULL`
      )
      .bind(packlisteId),
    db
      .prepare(
        `SELECT id, transport_id FROM packlisten_eintraege_temporaer
         WHERE packliste_id = ? AND transport_id IS NOT NULL`
      )
      .bind(packlisteId),
    db
      .prepare(
        `SELECT pem.packlisten_eintrag_id AS id, pem.mitreisender_id AS mid, pem.transport_id
         FROM packlisten_eintrag_mitreisende pem
         INNER JOIN packlisten_eintraege pe ON pe.id = pem.packlisten_eintrag_id
         WHERE pe.packliste_id = ? AND pem.transport_id IS NOT NULL`
      )
      .bind(packlisteId),
    db
      .prepare(
        `SELECT pem.packlisten_eintrag_id AS id, pem.mitreisender_id AS mid, pem.transport_id
         FROM packlisten_eintrag_mitreisende_temporaer pem
         INNER JOIN packlisten_eintraege_temporaer pe ON pe.id = pem.packlisten_eintrag_id
         WHERE pe.packliste_id = ? AND pem.transport_id IS NOT NULL`
      )
      .bind(packlisteId),
  ])

  const updates: D1PreparedStatement[] = []

  for (const row of (normal.results || []) as TidRow[]) {
    if (vacSet.has(row.transport_id)) continue
    const next = resolveVacationPackTransportId(row.transport_id, vacIds, vehicles)
    if (next && next !== row.transport_id) {
      updates.push(
        db
          .prepare(
            `UPDATE packlisten_eintraege SET transport_id = ?, updated_at = datetime('now') WHERE id = ?`
          )
          .bind(next, row.id)
      )
    }
  }

  for (const row of (temp.results || []) as TidRow[]) {
    if (vacSet.has(row.transport_id)) continue
    const next = resolveVacationPackTransportId(row.transport_id, vacIds, vehicles)
    if (next && next !== row.transport_id) {
      updates.push(
        db
          .prepare(
            `UPDATE packlisten_eintraege_temporaer SET transport_id = ?, updated_at = datetime('now') WHERE id = ?`
          )
          .bind(next, row.id)
      )
    }
  }

  type PemRow = { id: string; mid: string; transport_id: string }
  for (const row of (pem.results || []) as PemRow[]) {
    if (vacSet.has(row.transport_id)) continue
    const next = resolveVacationPackTransportId(row.transport_id, vacIds, vehicles)
    if (next && next !== row.transport_id) {
      updates.push(
        db
          .prepare(
            `UPDATE packlisten_eintrag_mitreisende
             SET transport_id = ?
             WHERE packlisten_eintrag_id = ? AND mitreisender_id = ?`
          )
          .bind(next, row.id, row.mid)
      )
    }
  }

  for (const row of (pemTemp.results || []) as PemRow[]) {
    if (vacSet.has(row.transport_id)) continue
    const next = resolveVacationPackTransportId(row.transport_id, vacIds, vehicles)
    if (next && next !== row.transport_id) {
      updates.push(
        db
          .prepare(
            `UPDATE packlisten_eintrag_mitreisende_temporaer
             SET transport_id = ?
             WHERE packlisten_eintrag_id = ? AND mitreisender_id = ?`
          )
          .bind(next, row.id, row.mid)
      )
    }
  }

  const CHUNK = 40
  for (let i = 0; i < updates.length; i += CHUNK) {
    await db.batch(updates.slice(i, i + CHUNK))
  }
}

/** Defaults für neuen Urlaub schreiben (nur wenn noch keine Auswahl). */
export async function ensureVacationTransportDefaults(
  db: D1Database,
  vacationId: string,
  startdatum: string,
  abfahrtdatum?: string | null
): Promise<string[]> {
  const existing = await getVacationTransportIds(db, vacationId)
  if (existing.length > 0) return existing
  const vehicles = await getTransportVehicles(db)
  const gruppeIds = await getTransportGruppeIdsForVacation(db, vacationId)
  const eligible = filterVehiclesByGruppeIds(vehicles, gruppeIds)
  const dateYmd = vacationActivityDate({ startdatum, abfahrtdatum })
  const ids = defaultTransportIdsForDate(eligible, dateYmd)
  if (ids.length > 0) {
    await setVacationTransports(db, vacationId, ids)
  }
  return ids
}

/**
 * Fahrzeug ersetzen: altes schließen, neues anlegen, Ausrüstung + zukünftige Urlaube/Packlisten umbiegen.
 */
export async function replaceTransportVehicle(
  db: D1Database,
  oldId: string,
  tauschdatum: string,
  newInput: TransportVehicleInput
): Promise<{ newId: string } | null> {
  const old = await getTransportVehicleById(db, oldId)
  if (!old) return null
  const swap = tauschdatum.trim().slice(0, 10)
  if (!swap) return null

  const oldBis = dayBeforeYmd(swap)
  // Name bleibt UNIQUE: altes Fahrzeug umbenennen, damit der neue Name frei ist
  const desiredNewName = newInput.name.trim() || old.name
  let archivedName = `${old.name} (bis ${oldBis})`
  if (archivedName === desiredNewName || archivedName === old.name) {
    archivedName = `${old.name} (bis ${oldBis}, ${oldId.slice(0, 8)})`
  }
  try {
    await db
      .prepare('UPDATE transportmittel SET name = ?, aktiv_bis = ? WHERE id = ?')
      .bind(archivedName, oldBis, oldId)
      .run()
  } catch {
    archivedName = `${old.name} (${oldId.slice(0, 8)})`
    await db
      .prepare('UPDATE transportmittel SET name = ?, aktiv_bis = ? WHERE id = ?')
      .bind(archivedName, oldBis, oldId)
      .run()
  }

  const newId = await createTransportVehicle(db, {
    ...newInput,
    name: desiredNewName,
    fahrzeugtyp: newInput.fahrzeugtyp || old.fahrzeugtyp,
    aktivVon: swap,
    aktivBis: newInput.aktivBis ?? null,
    gruppeId: newInput.gruppeId ?? old.gruppe_id ?? null,
    urlaubStandard: newInput.urlaubStandard ?? old.urlaub_standard ?? false,
  })
  if (!newId) {
    // Rollback Name soweit möglich
    await db
      .prepare('UPDATE transportmittel SET name = ?, aktiv_bis = NULL WHERE id = ?')
      .bind(old.name, oldId)
      .run()
    return null
  }

  await db
    .prepare('UPDATE transportmittel SET ersetzt_durch_id = ? WHERE id = ?')
    .bind(newId, oldId)
    .run()

  await db
    .prepare(
      `UPDATE transportmittel SET traeger_transport_id = ? WHERE traeger_transport_id = ?`
    )
    .bind(newId, oldId)
    .run()

  // Zukunftige Urlaubs-Zuordnungen umbiegen (Abfahrt/Start >= Tausch)
  // INSERT OR IGNORE + DELETE vermeidet PK-Konflikte, falls das neue Fahrzeug schon gewählt ist
  await db
    .prepare(
      `INSERT OR IGNORE INTO urlaub_transportmittel (urlaub_id, transport_id)
       SELECT urlaub_id, ?
       FROM urlaub_transportmittel
       WHERE transport_id = ?
         AND urlaub_id IN (
           SELECT id FROM urlaube
           WHERE COALESCE(NULLIF(TRIM(abfahrtdatum), ''), startdatum) >= ?
         )`
    )
    .bind(newId, oldId, swap)
    .run()
  await db
    .prepare(
      `DELETE FROM urlaub_transportmittel
       WHERE transport_id = ?
         AND urlaub_id IN (
           SELECT id FROM urlaube
           WHERE COALESCE(NULLIF(TRIM(abfahrtdatum), ''), startdatum) >= ?
         )`
    )
    .bind(oldId, swap)
    .run()

  await db
    .prepare(
      `UPDATE urlaub_mitreisende
       SET transport_id = ?
       WHERE transport_id = ?
         AND urlaub_id IN (
           SELECT id FROM urlaube
           WHERE COALESCE(NULLIF(TRIM(abfahrtdatum), ''), startdatum) >= ?
         )`
    )
    .bind(newId, oldId, swap)
    .run()

  await db
    .prepare(
      `UPDATE packlisten_eintraege
       SET transport_id = ?
       WHERE transport_id = ?
         AND packliste_id IN (
           SELECT p.id FROM packlisten p
           INNER JOIN urlaube u ON u.id = p.urlaub_id
           WHERE COALESCE(NULLIF(TRIM(u.abfahrtdatum), ''), u.startdatum) >= ?
         )`
    )
    .bind(newId, oldId, swap)
    .run()

  await db
    .prepare(
      `UPDATE packlisten_eintraege_temporaer
       SET transport_id = ?
       WHERE transport_id = ?
         AND packliste_id IN (
           SELECT p.id FROM packlisten p
           INNER JOIN urlaube u ON u.id = p.urlaub_id
           WHERE COALESCE(NULLIF(TRIM(u.abfahrtdatum), ''), u.startdatum) >= ?
         )`
    )
    .bind(newId, oldId, swap)
    .run()

  await db
    .prepare(
      `UPDATE packlisten_eintrag_mitreisende
       SET transport_id = ?
       WHERE transport_id = ?
         AND packlisten_eintrag_id IN (
           SELECT pe.id FROM packlisten_eintraege pe
           INNER JOIN packlisten p ON p.id = pe.packliste_id
           INNER JOIN urlaube u ON u.id = p.urlaub_id
           WHERE COALESCE(NULLIF(TRIM(u.abfahrtdatum), ''), u.startdatum) >= ?
         )`
    )
    .bind(newId, oldId, swap)
    .run()

  // Ausrüstungs-Stammdaten: alle Zuordnungen auf das neue Fahrzeug umbiegen (nur bei Ersatz)
  await db
    .prepare('UPDATE ausruestungsgegenstaende SET transport_id = ?, updated_at = datetime(\'now\') WHERE transport_id = ?')
    .bind(newId, oldId)
    .run()

  return { newId }
}

/**
 * Abrufen der manuellen Festgewicht-Einträge eines Transportmittels
 */
export async function getTransportVehicleFestgewichtManuell(
  db: D1Database,
  transportId: string
): Promise<TransportVehicleFestgewichtManuell[]> {
  try {
    const result = await db
      .prepare('SELECT * FROM transportmittel_festgewicht_manuell WHERE transport_id = ? ORDER BY titel')
      .bind(transportId)
      .all<TransportVehicleFestgewichtManuell>()
    return result.results || []
  } catch (error) {
    console.error('Error fetching transport vehicle festgewicht manuell:', error)
    return []
  }
}

/**
 * Erstellen eines manuellen Festgewicht-Eintrags
 */
export async function createTransportVehicleFestgewichtManuell(
  db: D1Database,
  transportId: string,
  titel: string,
  gewicht: number
): Promise<string | null> {
  try {
    const id = crypto.randomUUID()
    await db
      .prepare(
        'INSERT INTO transportmittel_festgewicht_manuell (id, transport_id, titel, gewicht) VALUES (?, ?, ?, ?)'
      )
      .bind(id, transportId, titel, gewicht)
      .run()
    return id
  } catch (error) {
    console.error('Error creating transport vehicle festgewicht manuell:', error)
    return null
  }
}

/**
 * Aktualisieren eines manuellen Festgewicht-Eintrags
 */
export async function updateTransportVehicleFestgewichtManuell(
  db: D1Database,
  id: string,
  titel: string,
  gewicht: number
): Promise<boolean> {
  try {
    await db
      .prepare('UPDATE transportmittel_festgewicht_manuell SET titel = ?, gewicht = ? WHERE id = ?')
      .bind(titel, gewicht, id)
      .run()
    return true
  } catch (error) {
    console.error('Error updating transport vehicle festgewicht manuell:', error)
    return false
  }
}

/**
 * Löschen eines manuellen Festgewicht-Eintrags
 */
export async function deleteTransportVehicleFestgewichtManuell(
  db: D1Database,
  id: string
): Promise<boolean> {
  try {
    await db.prepare('DELETE FROM transportmittel_festgewicht_manuell WHERE id = ?').bind(id).run()
    return true
  } catch (error) {
    console.error('Error deleting transport vehicle festgewicht manuell:', error)
    return false
  }
}

/**
 * Abrufen der Ausrüstungsgegenstände mit Status "Fest Installiert" für ein Transportmittel.
 * Gesamtgewicht = einzelgewicht × standard_anzahl pro Position.
 */
export async function getEquipmentItemsFestInstalliertByTransport(
  db: D1Database,
  transportId: string
): Promise<Array<{ id: string; was: string; einzelgewicht: number; standard_anzahl: number; gesamtgewicht: number }>> {
  try {
    const result = await db
      .prepare(
        `SELECT id, was, COALESCE(einzelgewicht, 0) as einzelgewicht, COALESCE(standard_anzahl, 1) as standard_anzahl,
                (COALESCE(einzelgewicht, 0) * COALESCE(standard_anzahl, 1)) as gesamtgewicht
         FROM ausruestungsgegenstaende 
         WHERE transport_id = ? AND status = 'Fest Installiert'`
      )
      .bind(transportId)
      .all<{ id: string; was: string; einzelgewicht: number; standard_anzahl: number; gesamtgewicht: number }>()
    return result.results || []
  } catch (error) {
    console.error('Error fetching equipment items fest installiert:', error)
    return []
  }
}

/**
 * Festgewicht-Summen für ein Transportmittel (für Übersicht)
 */
export async function getTransportVehicleFestgewichtSums(
  db: D1Database,
  transportId: string
): Promise<{ manuellSum: number; equipmentSum: number; total: number }> {
  let manuellSum = 0
  let equipmentSum = 0
  try {
    const manuell = await db
      .prepare(
        'SELECT COALESCE(SUM(gewicht), 0) as s FROM transportmittel_festgewicht_manuell WHERE transport_id = ?'
      )
      .bind(transportId)
      .first<{ s: number }>()
    manuellSum = manuell?.s ?? 0
  } catch {
    // Tabelle existiert möglicherweise noch nicht
  }
  try {
    const equip = await db
      .prepare(
        `SELECT COALESCE(SUM(einzelgewicht * COALESCE(standard_anzahl, 1)), 0) as s 
         FROM ausruestungsgegenstaende 
         WHERE transport_id = ? AND status = 'Fest Installiert'`
      )
      .bind(transportId)
      .first<{ s: number }>()
    equipmentSum = equip?.s ?? 0
  } catch {
    // ignore
  }
  return { manuellSum, equipmentSum, total: manuellSum + equipmentSum }
}

export type TransportVehicleWithFestgewicht = TransportVehicle & { festgewichtTotal: number }

/**
 * Transportmittel mit Festgewicht-Gesamtsumme (für Übersicht)
 * Festgewicht in 2 Batch-Queries (wie getPackStatus), kein N+1 pro Fahrzeug.
 */
export async function getTransportVehiclesWithFestgewicht(
  db: D1Database
): Promise<TransportVehicleWithFestgewicht[]> {
  const vehicles = await getTransportVehicles(db)
  const festSums = new Map<string, { manuell: number; equipment: number }>()
  for (const v of vehicles) {
    festSums.set(v.id, { manuell: 0, equipment: 0 })
  }
  try {
    const manuellAll = await db
      .prepare(
        'SELECT transport_id, COALESCE(SUM(gewicht), 0) as s FROM transportmittel_festgewicht_manuell GROUP BY transport_id'
      )
      .all<{ transport_id: string; s: number }>()
    for (const r of manuellAll.results || []) {
      const entry = festSums.get(r.transport_id)
      if (entry) entry.manuell = r.s
    }
  } catch {
    // Tabelle existiert möglicherweise noch nicht
  }
  try {
    const equipAll = await db
      .prepare(
        `SELECT transport_id, COALESCE(SUM(einzelgewicht * COALESCE(standard_anzahl, 1)), 0) as s
         FROM ausruestungsgegenstaende WHERE status = 'Fest Installiert' AND transport_id IS NOT NULL GROUP BY transport_id`
      )
      .all<{ transport_id: string; s: number }>()
    for (const r of equipAll.results || []) {
      const entry = festSums.get(r.transport_id)
      if (entry) entry.equipment = r.s
    }
  } catch {
    // ignore
  }
  return vehicles.map(v => {
    const s = festSums.get(v.id) ?? { manuell: 0, equipment: 0 }
    return { ...v, festgewichtTotal: s.manuell + s.equipment }
  })
}

export interface PackStatusTransportOverview {
  transportId: string
  transportName: string
  fahrzeugtyp?: string | null
  /** Kapazität: ZGG−Eigengewicht bzw. max_traglast bei Anbauten */
  zuladung: number
  festInstalliert: number
  beladung: number
  /** Körpergewichte der zugeordneten Personen */
  personenGewicht: number
  /** Anbauten: Eigengewicht+Beladung, die auf diesen Träger wirken */
  anbautenGewicht: number
  reserve: number
  /** Wirksames Stützlast-Limit (nur Zug/Gezogenes), sonst null */
  stuetzlastLimit?: number | null
  /** true wenn Anbau ohne gewählten Träger */
  anbauOhneTraeger?: boolean
  /** Hinweistext z.B. „+ X kg am Träger“ */
  traegerHinweis?: string | null
}

export interface PackStatusEntryOhneGewicht {
  id: string
  was: string
  anzahl: number
  /** Für Gewichtsberechnung: pauschal = anzahl, pro Person = Summe der zugeordneten Mengen */
  effective_anzahl: number
  mitreisenden_typ?: 'pauschal' | 'alle' | 'ausgewaehlte'
  /** Anzahl zugeordneter Personen (nur bei personengebundenen Einträgen) */
  personen_anzahl?: number
  hauptkategorie: string
  transport_id?: string | null
  transport_name?: string | null
  gegenstand_id?: string
  is_temporaer?: boolean
}

export interface PackStatusProgressHauptkategorie {
  hauptkategorie: string
  gepackt: number
  gesamt: number
  prozent: number
}

export interface PackStatusData {
  transportOverview: PackStatusTransportOverview[]
  entriesOhneGewicht: PackStatusEntryOhneGewicht[]
  progressHauptkategorien: PackStatusProgressHauptkategorie[]
}

/**
 * Pack-Status für einen Urlaub: Gewichtsübersicht, Einträge ohne Gewicht, Fortschritt
 */
export async function getPackStatus(db: D1Database, vacationId: string): Promise<PackStatusData | null> {
  try {
    const packlisteResult = await db
      .prepare('SELECT id FROM packlisten WHERE urlaub_id = ?')
      .bind(vacationId)
      .first<{ id: string }>()
    const packlisteId = packlisteResult?.id
    if (!packlisteId) return null

    const transporte = await getVacationTransports(db, vacationId)
    const transportIds = transporte.map((t) => t.id)
    const transportIdSet = new Set(transportIds)

    // Festgewicht nur für Urlaubs-Transporte (2 Batch-Queries)
    const festSums = new Map<string, { manuell: number; equipment: number }>()
    for (const t of transporte) {
      festSums.set(t.id, { manuell: 0, equipment: 0 })
    }
    if (transportIds.length > 0) {
      const placeholders = transportIds.map(() => '?').join(',')
      const manuellAll = await db
        .prepare(
          `SELECT transport_id, COALESCE(SUM(gewicht), 0) as s
           FROM transportmittel_festgewicht_manuell
           WHERE transport_id IN (${placeholders})
           GROUP BY transport_id`
        )
        .bind(...transportIds)
        .all<{ transport_id: string; s: number }>()
      for (const r of manuellAll.results || []) {
        const entry = festSums.get(r.transport_id)
        if (entry) entry.manuell = r.s
      }
      const equipAll = await db
        .prepare(
          `SELECT transport_id, COALESCE(SUM(einzelgewicht * COALESCE(standard_anzahl, 1)), 0) as s
           FROM ausruestungsgegenstaende
           WHERE status = 'Fest Installiert' AND transport_id IN (${placeholders})
           GROUP BY transport_id`
        )
        .bind(...transportIds)
        .all<{ transport_id: string; s: number }>()
      for (const r of equipAll.results || []) {
        const entry = festSums.get(r.transport_id)
        if (entry) entry.equipment = r.s
      }
    }

    const beladungQuery = `
      SELECT pe.transport_id,
        COALESCE(SUM(
          CASE
            WHEN ag.mitreisenden_typ = 'pauschal' THEN COALESCE(pe.einzelgewicht_override, ag.einzelgewicht) * pe.anzahl
            ELSE COALESCE(pem.einzelgewicht_override, pe.einzelgewicht_override, ag.einzelgewicht) * COALESCE(pem.anzahl, pe.anzahl)
          END
        ), 0) as gewicht
      FROM packlisten_eintraege pe
      JOIN ausruestungsgegenstaende ag ON pe.gegenstand_id = ag.id
      LEFT JOIN packlisten_eintrag_mitreisende pem ON pem.packlisten_eintrag_id = pe.id
      WHERE pe.packliste_id = ? AND pe.transport_id IS NOT NULL
        AND (ag.mitreisenden_typ = 'pauschal' OR pem.mitreisender_id IS NOT NULL)
        AND (
          (ag.mitreisenden_typ = 'pauschal' AND COALESCE(pe.einzelgewicht_override, ag.einzelgewicht) IS NOT NULL AND COALESCE(pe.einzelgewicht_override, ag.einzelgewicht) > 0)
          OR (ag.mitreisenden_typ != 'pauschal' AND COALESCE(pem.einzelgewicht_override, pe.einzelgewicht_override, ag.einzelgewicht) IS NOT NULL AND COALESCE(pem.einzelgewicht_override, pe.einzelgewicht_override, ag.einzelgewicht) > 0)
        )
      GROUP BY pe.transport_id
    `
    const beladungResult = await db
      .prepare(beladungQuery)
      .bind(packlisteId)
      .all<{ transport_id: string; gewicht: number }>()
    const beladungByTransport = new Map<string, number>()
    for (const t of transporte) {
      beladungByTransport.set(t.id, 0)
    }
    for (const r of beladungResult.results || []) {
      if (!transportIdSet.has(r.transport_id)) continue
      const cur = beladungByTransport.get(r.transport_id) ?? 0
      beladungByTransport.set(r.transport_id, cur + r.gewicht)
    }

    const tempBeladungQuery = `
      SELECT pet.transport_id,
        COALESCE(SUM(
          CASE
            WHEN pem.mitreisender_id IS NULL THEN pet.einzelgewicht * pet.anzahl
            ELSE COALESCE(pem.einzelgewicht_override, pet.einzelgewicht) * COALESCE(pem.anzahl, pet.anzahl)
          END
        ), 0) as gewicht
      FROM packlisten_eintraege_temporaer pet
      LEFT JOIN packlisten_eintrag_mitreisende_temporaer pem ON pem.packlisten_eintrag_id = pet.id
      WHERE pet.packliste_id = ? AND pet.transport_id IS NOT NULL
        AND (
          (pem.mitreisender_id IS NULL AND pet.einzelgewicht IS NOT NULL AND pet.einzelgewicht > 0)
          OR (pem.mitreisender_id IS NOT NULL AND COALESCE(pem.einzelgewicht_override, pet.einzelgewicht) IS NOT NULL AND COALESCE(pem.einzelgewicht_override, pet.einzelgewicht) > 0)
        )
        AND (
          pem.mitreisender_id IS NOT NULL
          OR NOT EXISTS (
            SELECT 1 FROM packlisten_eintrag_mitreisende_temporaer x WHERE x.packlisten_eintrag_id = pet.id
          )
        )
      GROUP BY pet.transport_id
    `
    const tempBeladungResult = await db
      .prepare(tempBeladungQuery)
      .bind(packlisteId)
      .all<{ transport_id: string; gewicht: number }>()
    for (const r of tempBeladungResult.results || []) {
      if (!transportIdSet.has(r.transport_id)) continue
      const cur = beladungByTransport.get(r.transport_id) ?? 0
      beladungByTransport.set(r.transport_id, cur + r.gewicht)
    }

    // Pauschalen: pro Kategorie/Hauptkategorie genau einmal, wenn mindestens ein inbegriffener Eintrag
    const mitreisendeCountResult = await db
      .prepare('SELECT COUNT(*) as c FROM urlaub_mitreisende WHERE urlaub_id = ?')
      .bind(vacationId)
      .first<{ c: number }>()
    const mitreisendeCount = mitreisendeCountResult?.c ?? 0
    const firstZug = transporte.find((t) => isZugfaehig(t.fahrzeugtyp))
    const firstTransportId = firstZug?.id ?? transporte[0]?.id ?? null

    // Kategorien mit Pauschale: Hat mindestens ein inbegriffenes Item in der Packliste?
    const kategorienPauschalResult = await db
      .prepare(
        `SELECT k.id, k.pauschalgewicht, k.pauschal_pro_person, k.pauschal_transport_id
         FROM kategorien k
         WHERE (k.pauschalgewicht IS NOT NULL AND k.pauschalgewicht > 0)
           AND EXISTS (
             SELECT 1 FROM packlisten_eintraege pe
             JOIN ausruestungsgegenstaende ag ON pe.gegenstand_id = ag.id
             WHERE pe.packliste_id = ? AND ag.kategorie_id = k.id
               AND COALESCE(ag.in_pauschale_inbegriffen, 0) = 1
           )`
      )
      .bind(packlisteId)
      .all<{ id: string; pauschalgewicht: number; pauschal_pro_person?: number; pauschal_transport_id?: string | null }>()

    for (const row of kategorienPauschalResult.results || []) {
      const gewicht =
        Number(row.pauschalgewicht) * (row.pauschal_pro_person ? mitreisendeCount : 1)
      const tid = row.pauschal_transport_id || firstTransportId
      if (tid && transportIdSet.has(tid)) {
        const cur = beladungByTransport.get(tid) ?? 0
        beladungByTransport.set(tid, cur + gewicht)
      }
    }

    // Hauptkategorien mit Pauschale: Inbegriffene Items in Unterkategorien OHNE eigene Pauschale
    const hauptkategorienPauschalResult = await db
      .prepare(
        `SELECT hk.id, hk.pauschalgewicht, hk.pauschal_pro_person, hk.pauschal_transport_id
         FROM hauptkategorien hk
         WHERE (hk.pauschalgewicht IS NOT NULL AND hk.pauschalgewicht > 0)
           AND EXISTS (
             SELECT 1 FROM packlisten_eintraege pe
             JOIN ausruestungsgegenstaende ag ON pe.gegenstand_id = ag.id
             JOIN kategorien k ON ag.kategorie_id = k.id
             WHERE pe.packliste_id = ? AND k.hauptkategorie_id = hk.id
               AND COALESCE(ag.in_pauschale_inbegriffen, 0) = 1
               AND (k.pauschalgewicht IS NULL OR k.pauschalgewicht = 0)
           )`
      )
      .bind(packlisteId)
      .all<{ id: string; pauschalgewicht: number; pauschal_pro_person?: number; pauschal_transport_id?: string | null }>()

    for (const row of hauptkategorienPauschalResult.results || []) {
      const gewicht =
        Number(row.pauschalgewicht) * (row.pauschal_pro_person ? mitreisendeCount : 1)
      const tid = row.pauschal_transport_id || firstTransportId
      if (tid && transportIdSet.has(tid)) {
        const cur = beladungByTransport.get(tid) ?? 0
        beladungByTransport.set(tid, cur + gewicht)
      }
    }

    // Personengewichte (eine Batch-Query)
    const personenGewichtByTransport = new Map<string, number>()
    for (const t of transporte) personenGewichtByTransport.set(t.id, 0)
    const zugIds = transporte.filter((t) => isZugfaehig(t.fahrzeugtyp)).map((t) => t.id)
    // Ohne Sitzplatz-Zuordnung („Automatisch“): erstes Zugfahrzeug im Urlaub
    const defaultSitzId = zugIds[0] ?? null
    const personenRows = await db
      .prepare(
        `SELECT um.transport_id as sitz_transport_id, m.koerpergewicht
         FROM urlaub_mitreisende um
         INNER JOIN mitreisende m ON m.id = um.mitreisender_id
         WHERE um.urlaub_id = ?`
      )
      .bind(vacationId)
      .all<{ sitz_transport_id: string | null; koerpergewicht: number | null }>()
    for (const r of personenRows.results || []) {
      const kg = r.koerpergewicht != null ? Number(r.koerpergewicht) : 0
      if (!(kg > 0)) continue
      // Sitzplatz nur zählen, wenn es ein Zugfahrzeug des Urlaubs ist
      const sitzOk =
        r.sitz_transport_id &&
        transportIdSet.has(r.sitz_transport_id) &&
        zugIds.includes(r.sitz_transport_id)
      const tid = sitzOk ? r.sitz_transport_id! : defaultSitzId
      if (!tid) continue
      personenGewichtByTransport.set(tid, (personenGewichtByTransport.get(tid) ?? 0) + kg)
    }

    // Anbau-Aufschlag auf Träger (Memory)
    const anbautenGewichtByTraeger = new Map<string, number>()
    for (const t of transporte) anbautenGewichtByTraeger.set(t.id, 0)
    for (const anbau of transporte.filter((t) => isAnbau(t.fahrzeugtyp))) {
      const beladungAnbau = beladungByTransport.get(anbau.id) ?? 0
      const aufschlag = anbau.eigengewicht + beladungAnbau
      const traegerId = anbau.traeger_transport_id
      if (traegerId && transportIdSet.has(traegerId)) {
        anbautenGewichtByTraeger.set(
          traegerId,
          (anbautenGewichtByTraeger.get(traegerId) ?? 0) + aufschlag
        )
      }
    }

    const zugVehicles = transporte.filter((t) => isZugfaehig(t.fahrzeugtyp))
    const gezogenVehicles = transporte.filter((t) => isGezogen(t.fahrzeugtyp))
    const firstZugVehicle = zugVehicles[0]
    const firstGezogenVehicle = gezogenVehicles[0]
    const stuetzlastLimit =
      firstZugVehicle && firstGezogenVehicle
        ? effectiveStuetzlast(firstZugVehicle.max_stuetzlast, firstGezogenVehicle.max_stuetzlast)
        : null

    const transportOverview: PackStatusTransportOverview[] = transporte.map((t) => {
      const isAnbauTyp = isAnbau(t.fahrzeugtyp)
      const zuladung = isAnbauTyp
        ? t.max_traglast != null && t.max_traglast > 0
          ? t.max_traglast
          : Math.max(t.zul_gesamtgewicht - t.eigengewicht, 0)
        : t.zul_gesamtgewicht - t.eigengewicht
      const fest = festSums.get(t.id)
      const festInstalliert = fest ? fest.manuell + fest.equipment : 0
      const beladung = beladungByTransport.get(t.id) ?? 0
      const personenGewicht = personenGewichtByTransport.get(t.id) ?? 0
      const anbautenGewicht = anbautenGewichtByTraeger.get(t.id) ?? 0
      // Anbau: Reserve gegen Traglast (ohne Eigengewicht/Personen/Fest)
      // Träger: Zuladung − Fest − Beladung − Personen − Anbauten
      const reserve = isAnbauTyp
        ? zuladung - beladung
        : zuladung - festInstalliert - beladung - personenGewicht - anbautenGewicht
      const anbauOhneTraeger =
        isAnbauTyp &&
        (!t.traeger_transport_id || !transportIdSet.has(t.traeger_transport_id))
      let traegerHinweis: string | null = null
      if (isAnbauTyp && t.traeger_transport_id && transportIdSet.has(t.traeger_transport_id)) {
        const aufschlag = t.eigengewicht + beladung
        const traeger = transporte.find((x) => x.id === t.traeger_transport_id)
        traegerHinweis = `+ ${aufschlag.toFixed(1).replace(/\.0$/, '')} kg am ${traeger?.name ?? 'Träger'}`
      }
      return {
        transportId: t.id,
        transportName: t.name,
        fahrzeugtyp: t.fahrzeugtyp ?? null,
        zuladung,
        festInstalliert: isAnbauTyp ? 0 : festInstalliert,
        beladung,
        personenGewicht: isAnbauTyp ? 0 : personenGewicht,
        anbautenGewicht: isAnbauTyp ? 0 : anbautenGewicht,
        reserve,
        stuetzlastLimit:
          isZugfaehig(t.fahrzeugtyp) || isGezogen(t.fahrzeugtyp) ? stuetzlastLimit : null,
        anbauOhneTraeger,
        traegerHinweis,
      }
    })

    const ohneGewichtQuery = `
      SELECT * FROM (
        SELECT pe.id, pe.gegenstand_id, ag.was, pe.anzahl, hk.titel as hauptkategorie,
          pe.transport_id, t.name as transport_name, 0 as is_temporaer,
          COALESCE(ag.mitreisenden_typ, 'pauschal') as mitreisenden_typ,
          CASE
            WHEN COALESCE(ag.mitreisenden_typ, 'pauschal') = 'pauschal' THEN pe.anzahl
            ELSE COALESCE((
              SELECT SUM(COALESCE(pem2.anzahl, pe.anzahl))
              FROM packlisten_eintrag_mitreisende pem2
              WHERE pem2.packlisten_eintrag_id = pe.id
            ), 0)
          END as effective_anzahl,
          CASE
            WHEN COALESCE(ag.mitreisenden_typ, 'pauschal') = 'pauschal' THEN 0
            ELSE COALESCE((
              SELECT COUNT(*)
              FROM packlisten_eintrag_mitreisende pem2
              WHERE pem2.packlisten_eintrag_id = pe.id
            ), 0)
          END as personen_anzahl
        FROM packlisten_eintraege pe
        JOIN ausruestungsgegenstaende ag ON pe.gegenstand_id = ag.id
        JOIN kategorien k ON ag.kategorie_id = k.id
        JOIN hauptkategorien hk ON k.hauptkategorie_id = hk.id
        LEFT JOIN transportmittel t ON pe.transport_id = t.id
        WHERE pe.packliste_id = ? AND ag.status != 'Fest Installiert'
          AND COALESCE(ag.in_pauschale_inbegriffen, 0) = 0
          AND (
            (COALESCE(ag.mitreisenden_typ, 'pauschal') = 'pauschal'
              AND (COALESCE(pe.einzelgewicht_override, ag.einzelgewicht) IS NULL OR COALESCE(pe.einzelgewicht_override, ag.einzelgewicht) = 0))
            OR (COALESCE(ag.mitreisenden_typ, 'pauschal') != 'pauschal'
              AND EXISTS (
                SELECT 1 FROM packlisten_eintrag_mitreisende pem_m
                WHERE pem_m.packlisten_eintrag_id = pe.id
                  AND COALESCE(pem_m.anzahl, pe.anzahl) > 0
                  AND (COALESCE(pem_m.einzelgewicht_override, pe.einzelgewicht_override, ag.einzelgewicht) IS NULL
                       OR COALESCE(pem_m.einzelgewicht_override, pe.einzelgewicht_override, ag.einzelgewicht) = 0)
              ))
          )
        UNION ALL
        SELECT pet.id, NULL as gegenstand_id, pet.was, pet.anzahl, hk.titel as hauptkategorie,
          pet.transport_id, t.name as transport_name, 1 as is_temporaer,
          CASE
            WHEN NOT EXISTS (
              SELECT 1 FROM packlisten_eintrag_mitreisende_temporaer x WHERE x.packlisten_eintrag_id = pet.id
            ) THEN 'pauschal'
            ELSE 'ausgewaehlte'
          END as mitreisenden_typ,
          CASE
            WHEN NOT EXISTS (
              SELECT 1 FROM packlisten_eintrag_mitreisende_temporaer x WHERE x.packlisten_eintrag_id = pet.id
            ) THEN pet.anzahl
            ELSE COALESCE((
              SELECT SUM(COALESCE(pem2.anzahl, pet.anzahl))
              FROM packlisten_eintrag_mitreisende_temporaer pem2
              WHERE pem2.packlisten_eintrag_id = pet.id
            ), 0)
          END as effective_anzahl,
          CASE
            WHEN NOT EXISTS (
              SELECT 1 FROM packlisten_eintrag_mitreisende_temporaer x WHERE x.packlisten_eintrag_id = pet.id
            ) THEN 0
            ELSE COALESCE((
              SELECT COUNT(*)
              FROM packlisten_eintrag_mitreisende_temporaer pem2
              WHERE pem2.packlisten_eintrag_id = pet.id
            ), 0)
          END as personen_anzahl
        FROM packlisten_eintraege_temporaer pet
        JOIN kategorien k ON pet.kategorie_id = k.id
        JOIN hauptkategorien hk ON k.hauptkategorie_id = hk.id
        LEFT JOIN transportmittel t ON pet.transport_id = t.id
        WHERE pet.packliste_id = ?
          AND (
            (NOT EXISTS (
              SELECT 1 FROM packlisten_eintrag_mitreisende_temporaer x WHERE x.packlisten_eintrag_id = pet.id
            ) AND (pet.einzelgewicht IS NULL OR pet.einzelgewicht = 0))
            OR (EXISTS (
              SELECT 1 FROM packlisten_eintrag_mitreisende_temporaer x WHERE x.packlisten_eintrag_id = pet.id
            ) AND EXISTS (
              SELECT 1 FROM packlisten_eintrag_mitreisende_temporaer pem_m
              WHERE pem_m.packlisten_eintrag_id = pet.id
                AND COALESCE(pem_m.anzahl, pet.anzahl) > 0
                AND (COALESCE(pem_m.einzelgewicht_override, pet.einzelgewicht) IS NULL
                     OR COALESCE(pem_m.einzelgewicht_override, pet.einzelgewicht) = 0)
            ))
          )
      )
      ORDER BY COALESCE(transport_name, 'zzz'), hauptkategorie, was
    `
    const ohneGewichtResult = await db
      .prepare(ohneGewichtQuery)
      .bind(packlisteId, packlisteId)
      .all<{
        id: string
        gegenstand_id: string | null
        was: string
        anzahl: number
        effective_anzahl: number
        mitreisenden_typ: string
        personen_anzahl: number
        hauptkategorie: string
        transport_id: string | null
        transport_name: string | null
        is_temporaer: number
      }>()
    const entriesOhneGewicht: PackStatusEntryOhneGewicht[] = (ohneGewichtResult.results || []).map(
      (r) => ({
        id: r.id,
        was: r.was,
        anzahl: r.anzahl,
        effective_anzahl: Number(r.effective_anzahl) || 0,
        mitreisenden_typ: (r.mitreisenden_typ || 'pauschal') as 'pauschal' | 'alle' | 'ausgewaehlte',
        personen_anzahl: Number(r.personen_anzahl) || 0,
        hauptkategorie: r.hauptkategorie,
        transport_id: r.transport_id ?? null,
        transport_name: r.transport_name ?? null,
        gegenstand_id: r.gegenstand_id ?? undefined,
        is_temporaer: !!r.is_temporaer,
      })
    )

    const progressQuery = `
      SELECT hk.titel as hauptkategorie,
        SUM(CASE WHEN ag.mitreisenden_typ = 'pauschal' THEN 1 ELSE 0 END) +
        SUM(CASE WHEN ag.mitreisenden_typ != 'pauschal' AND pem.mitreisender_id IS NOT NULL THEN 1 ELSE 0 END) as gesamt,
        SUM(CASE WHEN ag.mitreisenden_typ = 'pauschal' AND pe.gepackt THEN 1 ELSE 0 END) +
        SUM(CASE WHEN ag.mitreisenden_typ != 'pauschal' AND pem.gepackt THEN 1 ELSE 0 END) as gepackt
      FROM packlisten_eintraege pe
      JOIN ausruestungsgegenstaende ag ON pe.gegenstand_id = ag.id
      JOIN kategorien k ON ag.kategorie_id = k.id
      JOIN hauptkategorien hk ON k.hauptkategorie_id = hk.id
      LEFT JOIN packlisten_eintrag_mitreisende pem ON pem.packlisten_eintrag_id = pe.id
      WHERE pe.packliste_id = ? AND ag.status != 'Fest Installiert'
      GROUP BY hk.id, hk.titel, hk.reihenfolge
      ORDER BY hk.reihenfolge
    `
    const progressResult = await db
      .prepare(progressQuery)
      .bind(packlisteId)
      .all<{ hauptkategorie: string; gesamt: number; gepackt: number }>()

    const progressHauptkategorien: PackStatusProgressHauptkategorie[] = (
      progressResult.results || []
    ).map((r) => {
      const gesamt = Number(r.gesamt) || 0
      const gepackt = Number(r.gepackt) || 0
      return {
        hauptkategorie: r.hauptkategorie,
        gepackt,
        gesamt,
        prozent: gesamt > 0 ? Math.round((gepackt / gesamt) * 100) : 0
      }
    })

    return {
      transportOverview,
      entriesOhneGewicht,
      progressHauptkategorien
    }
  } catch (error) {
    console.error('Error fetching pack status:', error)
    return null
  }
}

export type PackEntryWeightScope = 'equipment' | 'packlist'

/**
 * Gewicht für einen Packlisteneintrag setzen (Ausrüstung oder urlaubsspezifischer Override).
 */
export async function setPackEntryWeight(
  db: D1Database,
  packEntryId: string,
  weight: number,
  scope: PackEntryWeightScope
): Promise<boolean> {
  if (weight <= 0 || !Number.isFinite(weight)) return false

  try {
    const temp = await isTemporaryPackingEintrag(db, packEntryId)
    if (temp) {
      const r = await db
        .prepare(
          'UPDATE packlisten_eintraege_temporaer SET einzelgewicht = ?, updated_at = datetime(\'now\') WHERE id = ?'
        )
        .bind(weight, packEntryId)
        .run()
      return r.meta.changes > 0
    }

    const entry = await db
      .prepare('SELECT gegenstand_id FROM packlisten_eintraege WHERE id = ?')
      .bind(packEntryId)
      .first<{ gegenstand_id: string }>()
    if (!entry?.gegenstand_id) return false

    if (scope === 'equipment') {
      await db
        .prepare('UPDATE ausruestungsgegenstaende SET einzelgewicht = ? WHERE id = ?')
        .bind(weight, entry.gegenstand_id)
        .run()
      await db
        .prepare(
          'UPDATE packlisten_eintraege SET einzelgewicht_override = NULL, updated_at = datetime(\'now\') WHERE id = ?'
        )
        .bind(packEntryId)
        .run()
      return true
    }

    const r = await db
      .prepare(
        'UPDATE packlisten_eintraege SET einzelgewicht_override = ?, updated_at = datetime(\'now\') WHERE id = ?'
      )
      .bind(weight, packEntryId)
      .run()
    return r.meta.changes > 0
  } catch (error) {
    console.error('Error setting pack entry weight:', error)
    return false
  }
}

/**
 * Urlaubsspezifisches Gewicht zurücksetzen (Override löschen → Ausrüstungswert gilt wieder).
 */
export async function clearPackEntryWeightOverride(
  db: D1Database,
  packEntryId: string,
  mitreisenderId?: string
): Promise<boolean> {
  try {
    if (mitreisenderId) {
      return clearPackEntryPersonWeightOverride(db, packEntryId, mitreisenderId)
    }

    const temp = await isTemporaryPackingEintrag(db, packEntryId)
    if (temp) {
      const r = await db
        .prepare(
          'UPDATE packlisten_eintraege_temporaer SET einzelgewicht = NULL, updated_at = datetime(\'now\') WHERE id = ?'
        )
        .bind(packEntryId)
        .run()
      return r.meta.changes > 0
    }

    const r = await db
      .prepare(
        'UPDATE packlisten_eintraege SET einzelgewicht_override = NULL, updated_at = datetime(\'now\') WHERE id = ?'
      )
      .bind(packEntryId)
      .run()
    return r.meta.changes > 0
  } catch (error) {
    console.error('Error clearing pack entry weight override:', error)
    return false
  }
}

/**
 * Urlaubsspezifisches Gewicht nur für eine Person setzen.
 */
export async function setPackEntryPersonWeight(
  db: D1Database,
  packEntryId: string,
  mitreisenderId: string,
  weight: number
): Promise<boolean> {
  if (weight <= 0 || !Number.isFinite(weight)) return false

  try {
    const temp = await isTemporaryPackingEintrag(db, packEntryId)
    const table = temp
      ? 'packlisten_eintrag_mitreisende_temporaer'
      : 'packlisten_eintrag_mitreisende'
    const r = await db
      .prepare(
        `UPDATE ${table} SET einzelgewicht_override = ? WHERE packlisten_eintrag_id = ? AND mitreisender_id = ?`
      )
      .bind(weight, packEntryId, mitreisenderId)
      .run()
    return r.meta.changes > 0
  } catch (error) {
    console.error('Error setting pack entry person weight:', error)
    return false
  }
}

/**
 * Personenspezifisches Gewicht zurücksetzen (Override löschen).
 */
export async function clearPackEntryPersonWeightOverride(
  db: D1Database,
  packEntryId: string,
  mitreisenderId: string
): Promise<boolean> {
  try {
    const temp = await isTemporaryPackingEintrag(db, packEntryId)
    const table = temp
      ? 'packlisten_eintrag_mitreisende_temporaer'
      : 'packlisten_eintrag_mitreisende'
    const r = await db
      .prepare(
        `UPDATE ${table} SET einzelgewicht_override = NULL WHERE packlisten_eintrag_id = ? AND mitreisender_id = ?`
      )
      .bind(packEntryId, mitreisenderId)
      .run()
    return r.meta.changes > 0
  } catch (error) {
    console.error('Error clearing pack entry person weight override:', error)
    return false
  }
}

/**
 * Eintrag in der Mitreisenden-Zuordnung für einen Packlisten-Eintrag.
 * `id` ist immer der Mitreisenden-ID; `anzahl` setzt optional einen
 * abweichenden Pro-Person-Wert (NULL → verwendet Eintrags-Gesamtanzahl).
 */
export type PackingItemMitreisenderInput = string | { id: string; anzahl?: number | null }

/**
 * Hinzufügen eines Gegenstands zur Packliste.
 *
 * Unterstützt Pro-Person-Mengen: Mitreisende können entweder als reine IDs
 * oder als `{ id, anzahl }` übergeben werden. Bei gesetzter `anzahl` wird der
 * Wert in `packlisten_eintrag_mitreisende.anzahl` hinterlegt (Migration 0003).
 */
export async function addPackingItem(
  db: D1Database,
  packlisteId: string,
  gegenstandId: string,
  anzahl: number,
  bemerkung?: string | null,
  transportId?: string | null,
  mitreisende?: PackingItemMitreisenderInput[],
  pauschalGruppenModus: PauschalGruppenModus = 'einmal'
): Promise<string | null> {
  try {
    const resolvedTransportId = await resolvePackTransportForPackliste(
      db,
      packlisteId,
      transportId
    )
    const id = crypto.randomUUID()
    await db
      .prepare(
        'INSERT INTO packlisten_eintraege (id, packliste_id, gegenstand_id, anzahl, bemerkung, transport_id, pauschal_gruppen_modus) VALUES (?, ?, ?, ?, ?, ?, ?)'
      )
      .bind(id, packlisteId, gegenstandId, anzahl, bemerkung || null, resolvedTransportId, pauschalGruppenModus)
      .run()

    // Add mitreisende associations if provided
    if (mitreisende && mitreisende.length > 0) {
      for (const entry of mitreisende) {
        const mitreisenderId = typeof entry === 'string' ? entry : entry.id
        const personAnzahl = typeof entry === 'string' ? null : (entry.anzahl ?? null)
        await db
          .prepare('INSERT INTO packlisten_eintrag_mitreisende (packlisten_eintrag_id, mitreisender_id, gepackt, anzahl) VALUES (?, ?, ?, ?)')
          .bind(id, mitreisenderId, 0, personAnzahl)
          .run()
      }
    }

    return id
  } catch (error) {
    console.error('Error adding packing item:', error)
    return null
  }
}

/**
 * Temporären Packlisteneintrag hinzufügen (nur diese Packliste, nicht in Ausrüstung)
 */
export async function addTemporaryPackingItem(
  db: D1Database,
  packlisteId: string,
  was: string,
  kategorieId: string,
  anzahl: number,
  bemerkung?: string | null,
  transportId?: string | null,
  mitreisende?: string[],
  pauschalGruppenModus: PauschalGruppenModus = 'einmal'
): Promise<string | null> {
  try {
    const resolvedTransportId = await resolvePackTransportForPackliste(
      db,
      packlisteId,
      transportId
    )
    const id = crypto.randomUUID()
    const modus = mitreisende && mitreisende.length > 0 ? 'einmal' : pauschalGruppenModus
    await db
      .prepare(
        `INSERT INTO packlisten_eintraege_temporaer (id, packliste_id, was, kategorie_id, anzahl, bemerkung, transport_id, pauschal_gruppen_modus) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(id, packlisteId, was.trim(), kategorieId, anzahl, bemerkung || null, resolvedTransportId, modus)
      .run()
    // optionale Mitreisende-Zuordnung für temporäre Einträge
    if (mitreisende && mitreisende.length > 0) {
      for (const mitreisenderId of mitreisende) {
        await db
          .prepare(
            'INSERT INTO packlisten_eintrag_mitreisende_temporaer (packlisten_eintrag_id, mitreisender_id, gepackt, gepackt_vorgemerkt) VALUES (?, ?, 0, 0)'
          )
          .bind(id, mitreisenderId)
          .run()
      }
    }
    return id
  } catch (error) {
    console.error('Error adding temporary packing item:', error)
    return null
  }
}

/**
 * Löschen eines Packartikels (normal oder temporär)
 */
export async function deletePackingItem(db: D1Database, id: string): Promise<boolean> {
  try {
    const r1 = await db.prepare('DELETE FROM packlisten_eintraege WHERE id = ?').bind(id).run()
    if (r1.meta.changes && r1.meta.changes > 0) return true
    await db.prepare('DELETE FROM packlisten_eintraege_temporaer WHERE id = ?').bind(id).run()
    return true
  } catch (error) {
    console.error('Error deleting packing item:', error)
    return false
  }
}

/**
 * Abrufen der Urlaubs-ID zu einem Packlisten-Eintrag (normal oder temporär)
 */
export async function getVacationIdFromPackingItem(
  db: D1Database,
  packingItemId: string
): Promise<string | null> {
  const map = await getVacationIdsFromPackingItems(db, [packingItemId])
  return map.get(packingItemId) ?? null
}

const PACKING_ITEM_IN_CHUNK = 80

/**
 * Urlaubs-IDs für viele Packlisten-Einträge in wenigen Queries (normal + temporär).
 * Vermeidet N+1 in Batch-APIs.
 */
export async function getVacationIdsFromPackingItems(
  db: D1Database,
  packingItemIds: string[]
): Promise<Map<string, string>> {
  const out = new Map<string, string>()
  const unique = [...new Set(packingItemIds.filter((id) => typeof id === 'string' && id.length > 0))]
  if (unique.length === 0) return out

  try {
    for (let i = 0; i < unique.length; i += PACKING_ITEM_IN_CHUNK) {
      const chunk = unique.slice(i, i + PACKING_ITEM_IN_CHUNK)
      const ph = chunk.map(() => '?').join(',')
      const [normal, temp] = await Promise.all([
        db
          .prepare(
            `SELECT pe.id AS id, p.urlaub_id AS urlaub_id
             FROM packlisten_eintraege pe
             JOIN packlisten p ON p.id = pe.packliste_id
             WHERE pe.id IN (${ph})`
          )
          .bind(...chunk)
          .all<{ id: string; urlaub_id: string }>(),
        db
          .prepare(
            `SELECT pet.id AS id, p.urlaub_id AS urlaub_id
             FROM packlisten_eintraege_temporaer pet
             JOIN packlisten p ON p.id = pet.packliste_id
             WHERE pet.id IN (${ph})`
          )
          .bind(...chunk)
          .all<{ id: string; urlaub_id: string }>(),
      ])
      for (const row of normal.results || []) out.set(String(row.id), String(row.urlaub_id))
      for (const row of temp.results || []) out.set(String(row.id), String(row.urlaub_id))
    }
  } catch (error) {
    console.error('Error fetching vacation ids from packing items:', error)
  }
  return out
}

/** IDs filtern, die zum angegebenen Urlaub gehören. */
export function filterPackingItemIdsForVacation(
  vacationByItemId: Map<string, string>,
  itemIds: string[],
  vacationId: string
): string[] {
  return itemIds.filter((id) => vacationByItemId.get(id) === vacationId)
}

type PackingItemBulkPatch = {
  transport_id?: string | null
  bemerkung?: string | null
  anzahl?: number
}

/**
 * Gleiches Patch auf viele Packlisten-Einträge (normal + temporär) per IN-UPDATE.
 */
export async function updatePackingItemsBatch(
  db: D1Database,
  itemIds: string[],
  updates: PackingItemBulkPatch
): Promise<number> {
  const unique = [...new Set(itemIds)]
  if (unique.length === 0) return 0

  const fields: string[] = []
  const values: (string | number | null)[] = []
  if (updates.transport_id !== undefined) {
    fields.push('transport_id = ?')
    values.push(updates.transport_id || null)
  }
  if (updates.bemerkung !== undefined) {
    fields.push('bemerkung = ?')
    values.push(updates.bemerkung || '')
  }
  if (updates.anzahl !== undefined) {
    fields.push('anzahl = ?')
    values.push(updates.anzahl)
  }
  if (fields.length === 0) return 0

  const setSql = `${fields.join(', ')}, updated_at = datetime('now')`
  let changed = 0
  try {
    for (let i = 0; i < unique.length; i += PACKING_ITEM_IN_CHUNK) {
      const chunk = unique.slice(i, i + PACKING_ITEM_IN_CHUNK)
      const ph = chunk.map(() => '?').join(',')
      const bind = [...values, ...chunk]
      const [r1, r2] = await db.batch([
        db
          .prepare(`UPDATE packlisten_eintraege SET ${setSql} WHERE id IN (${ph})`)
          .bind(...bind),
        db
          .prepare(`UPDATE packlisten_eintraege_temporaer SET ${setSql} WHERE id IN (${ph})`)
          .bind(...bind),
      ])
      changed += Number(r1?.meta?.changes ?? 0) + Number(r2?.meta?.changes ?? 0)
    }
    return changed
  } catch (error) {
    console.error('Error batch updating packing items:', error)
    return 0
  }
}

/**
 * Viele Packlisten-Einträge löschen (FK CASCADE für Mitreisende/Gruppen).
 */
export async function deletePackingItemsBatch(
  db: D1Database,
  itemIds: string[]
): Promise<number> {
  const unique = [...new Set(itemIds)]
  if (unique.length === 0) return 0
  let deleted = 0
  try {
    for (let i = 0; i < unique.length; i += PACKING_ITEM_IN_CHUNK) {
      const chunk = unique.slice(i, i + PACKING_ITEM_IN_CHUNK)
      const ph = chunk.map(() => '?').join(',')
      const [r1, r2] = await db.batch([
        db.prepare(`DELETE FROM packlisten_eintraege WHERE id IN (${ph})`).bind(...chunk),
        db
          .prepare(`DELETE FROM packlisten_eintraege_temporaer WHERE id IN (${ph})`)
          .bind(...chunk),
      ])
      deleted += Number(r1?.meta?.changes ?? 0) + Number(r2?.meta?.changes ?? 0)
    }
    return deleted
  } catch (error) {
    console.error('Error batch deleting packing items:', error)
    return 0
  }
}

export type AddPackingItemBatchInput = {
  gegenstandId: string
  anzahl?: number
  bemerkung?: string | null
  transportId?: string | null
  mitreisende?: PackingItemMitreisenderInput[]
  pauschalGruppenModus?: PauschalGruppenModus
}

/**
 * Mehrere Packlisten-Einträge inkl. Mitreisende in D1-Batches einfügen.
 */
export async function addPackingItemsBatch(
  db: D1Database,
  packlisteId: string,
  items: AddPackingItemBatchInput[]
): Promise<{ success: boolean; gegenstandId?: string; id?: string | null }[]> {
  const results: { success: boolean; gegenstandId?: string; id?: string | null }[] = []
  const statements: D1PreparedStatement[] = []
  const pending: {
    resultIndex: number
    itemIndex: number
    id: string
    gegenstandId: string
  }[] = []

  const vacationRow = await db
    .prepare('SELECT urlaub_id FROM packlisten WHERE id = ?')
    .bind(packlisteId)
    .first<{ urlaub_id: string }>()
  const vacationIds = vacationRow?.urlaub_id
    ? await getVacationTransportIds(db, vacationRow.urlaub_id)
    : []
  const vehicles = vacationIds.length > 0 ? await getTransportVehicles(db) : []

  items.forEach((item, itemIndex) => {
    if (!item.gegenstandId) {
      results.push({ success: false })
      return
    }
    const id = crypto.randomUUID()
    const anzahl = item.anzahl ?? 1
    const mitreisende = item.mitreisende ?? []
    const modus = item.pauschalGruppenModus ?? 'einmal'
    const resolvedTransportId =
      vacationIds.length > 0
        ? resolveVacationPackTransportId(item.transportId, vacationIds, vehicles)
        : item.transportId || null

    const resultIndex = results.length
    results.push({ success: false, gegenstandId: item.gegenstandId, id })
    pending.push({ resultIndex, itemIndex, id, gegenstandId: item.gegenstandId })

    statements.push(
      db
        .prepare(
          'INSERT INTO packlisten_eintraege (id, packliste_id, gegenstand_id, anzahl, bemerkung, transport_id, pauschal_gruppen_modus) VALUES (?, ?, ?, ?, ?, ?, ?)'
        )
        .bind(
          id,
          packlisteId,
          item.gegenstandId,
          anzahl,
          item.bemerkung || null,
          resolvedTransportId,
          modus
        )
    )

    for (const entry of mitreisende) {
      const mitreisenderId = typeof entry === 'string' ? entry : entry.id
      const personAnzahl = typeof entry === 'string' ? null : (entry.anzahl ?? null)
      statements.push(
        db
          .prepare(
            'INSERT INTO packlisten_eintrag_mitreisende (packlisten_eintrag_id, mitreisender_id, gepackt, anzahl) VALUES (?, ?, ?, ?)'
          )
          .bind(id, mitreisenderId, 0, personAnzahl)
      )
    }
  })

  if (statements.length === 0) return results

  try {
    const BATCH_CHUNK = 40
    for (let i = 0; i < statements.length; i += BATCH_CHUNK) {
      await db.batch(statements.slice(i, i + BATCH_CHUNK))
    }
    for (const p of pending) {
      results[p.resultIndex] = {
        success: true,
        gegenstandId: p.gegenstandId,
        id: p.id,
      }
    }
  } catch (error) {
    console.error('Error batch adding packing items:', error)
    for (const p of pending) {
      const src = items[p.itemIndex]
      if (!src) continue
      const id = await addPackingItem(
        db,
        packlisteId,
        src.gegenstandId,
        src.anzahl ?? 1,
        src.bemerkung,
        src.transportId ?? null,
        src.mitreisende ?? [],
        src.pauschalGruppenModus ?? 'einmal'
      )
      results[p.resultIndex] = {
        success: !!id,
        gegenstandId: p.gegenstandId,
        id,
      }
    }
  }
  return results
}

/**
 * Abrufen der Packliste-ID für einen Urlaub
 */
export async function getPacklisteId(db: D1Database, vacationId: string): Promise<string | null> {
  try {
    const result = await db.prepare('SELECT id FROM packlisten WHERE urlaub_id = ?').bind(vacationId).first<{ id: string }>()
    return result?.id || null
  } catch (error) {
    console.error('Error fetching packliste ID:', error)
    return null
  }
}

/**
 * ========================================
 * MITREISENDE (TRAVELERS) FUNCTIONS
 * ========================================
 */

/**
 * Abrufen aller Mitreisenden
 */
function sqliteBool(v: unknown): boolean {
  return v === true || v === 1
}

type MitreisenderRowRaw = {
  id: string
  name: string
  user_id?: string | null
  user_email?: string | null
  user_role?: string | null
  gruppe_name?: string | null
  gruppe_id?: string | null
  urlaub_standard_mitnehmen?: number | boolean | null
  is_default_member?: number | boolean
  personentyp?: string | null
  farbe?: string | null
  koerpergewicht?: number | null
  sitz_transport_id?: string | null
  created_at: string
}

function mapMitreisenderRow(r: MitreisenderRowRaw): Mitreisender {
  return {
    id: r.id,
    name: r.name,
    user_id: r.user_id ?? null,
    user_email: r.user_email ?? null,
    user_role: (r.user_role as UserRole | null) ?? null,
    is_default_member: sqliteBool(r.is_default_member),
    personentyp: (r.personentyp === 'kind' ? 'kind' : 'erwachsen') as Personentyp,
    gruppe_id: r.gruppe_id ?? null,
    gruppe_name: r.gruppe_name ?? null,
    urlaub_standard_mitnehmen: sqliteBool(r.urlaub_standard_mitnehmen),
    farbe: r.farbe ?? null,
    koerpergewicht: r.koerpergewicht != null ? Number(r.koerpergewicht) : null,
    sitz_transport_id: r.sitz_transport_id ?? null,
    created_at: r.created_at,
  }
}

const MITREISENDE_SELECT = `
  SELECT m.*, u.email as user_email, u.role as user_role,
         g.name as gruppe_name, g.urlaub_standard_mitnehmen
  FROM mitreisende m
  LEFT JOIN users u ON m.user_id = u.id
  LEFT JOIN mitreisenden_gruppe g ON m.gruppe_id = g.id
`

export async function getMitreisendenGruppen(db: D1Database): Promise<MitreisendenGruppe[]> {
  try {
    const result = await db
      .prepare(
        'SELECT * FROM mitreisenden_gruppe ORDER BY sort_order ASC, name ASC'
      )
      .all<{
        id: string
        name: string
        sort_order: number
        ist_standard_familie: number
        urlaub_standard_mitnehmen: number
        created_at: string
      }>()
    return (result.results || []).map((g) => ({
      id: g.id,
      name: g.name,
      sort_order: g.sort_order,
      created_at: g.created_at,
      ist_standard_familie: g.ist_standard_familie === 1,
      urlaub_standard_mitnehmen: g.urlaub_standard_mitnehmen === 1,
    }))
  } catch (error) {
    console.error('Error fetching mitreisenden_gruppe:', error)
    return []
  }
}

export async function countMitreisendeInGruppe(db: D1Database, gruppeId: string): Promise<number> {
  const row = await db
    .prepare('SELECT COUNT(*) AS c FROM mitreisende WHERE gruppe_id = ?')
    .bind(gruppeId)
    .first<{ c: number }>()
  return row?.c ?? 0
}

export async function createMitreisendenGruppe(
  db: D1Database,
  name: string,
  options: { urlaubStandardMitnehmen?: boolean; sortOrder?: number } = {}
): Promise<string | null> {
  try {
    const trimmed = name.trim()
    if (!trimmed) return null
    const id = crypto.randomUUID()
    let sortOrder = options.sortOrder
    if (sortOrder === undefined) {
      const maxRow = await db
        .prepare('SELECT COALESCE(MAX(sort_order), -1) AS m FROM mitreisenden_gruppe')
        .first<{ m: number }>()
      sortOrder = (maxRow?.m ?? -1) + 1
    }
    await db
      .prepare(
        `INSERT INTO mitreisenden_gruppe (id, name, sort_order, ist_standard_familie, urlaub_standard_mitnehmen)
         VALUES (?, ?, ?, 0, ?)`
      )
      .bind(id, trimmed, sortOrder, options.urlaubStandardMitnehmen ? 1 : 0)
      .run()
    return id
  } catch (error) {
    console.error('Error creating mitreisenden_gruppe:', error)
    return null
  }
}

export async function updateMitreisendenGruppe(
  db: D1Database,
  id: string,
  options: {
    name?: string
    urlaubStandardMitnehmen?: boolean
    sortOrder?: number
  }
): Promise<boolean> {
  try {
    const fields: string[] = []
    const values: (string | number)[] = []
    if (options.name !== undefined) {
      const trimmed = options.name.trim()
      if (!trimmed) return false
      fields.push('name = ?')
      values.push(trimmed)
    }
    if (options.urlaubStandardMitnehmen !== undefined) {
      fields.push('urlaub_standard_mitnehmen = ?')
      values.push(options.urlaubStandardMitnehmen ? 1 : 0)
    }
    if (options.sortOrder !== undefined) {
      fields.push('sort_order = ?')
      values.push(options.sortOrder)
    }
    if (fields.length === 0) return true
    values.push(id)
    const result = await db
      .prepare(`UPDATE mitreisenden_gruppe SET ${fields.join(', ')} WHERE id = ?`)
      .bind(...values)
      .run()
    return (result.meta.changes ?? 0) > 0
  } catch (error) {
    console.error('Error updating mitreisenden_gruppe:', error)
    return false
  }
}

export async function deleteMitreisendenGruppe(db: D1Database, id: string): Promise<boolean> {
  try {
    const count = await countMitreisendeInGruppe(db, id)
    if (count > 0) return false
    const result = await db
      .prepare('DELETE FROM mitreisenden_gruppe WHERE id = ?')
      .bind(id)
      .run()
    return (result.meta.changes ?? 0) > 0
  } catch (error) {
    console.error('Error deleting mitreisenden_gruppe:', error)
    return false
  }
}

export async function resolveDefaultGruppeId(db: D1Database, preferStandard: boolean): Promise<string> {
  if (preferStandard) {
    const row = await db
      .prepare(
        `SELECT id FROM mitreisenden_gruppe
         WHERE urlaub_standard_mitnehmen = 1
         ORDER BY sort_order ASC, name ASC LIMIT 1`
      )
      .first<{ id: string }>()
    if (row?.id) return row.id
  }
  const fallback = await db
    .prepare(
      `SELECT id FROM mitreisenden_gruppe ORDER BY sort_order ASC, name ASC LIMIT 1`
    )
    .first<{ id: string }>()
  return fallback?.id ?? (preferStandard ? 'grp-familie' : 'grp-weitere')
}

export async function mitreisendenGruppeExists(db: D1Database, id: string): Promise<boolean> {
  const row = await db
    .prepare('SELECT 1 AS ok FROM mitreisenden_gruppe WHERE id = ?')
    .bind(id)
    .first<{ ok: number }>()
  return row != null
}

export async function getMitreisenderStammdaten(
  db: D1Database,
  id: string
): Promise<{ personentyp: Personentyp; gruppe_id: string | null } | null> {
  const row = await db
    .prepare('SELECT personentyp, gruppe_id FROM mitreisende WHERE id = ?')
    .bind(id)
    .first<{ personentyp: string; gruppe_id: string | null }>()
  if (!row) return null
  return {
    personentyp: row.personentyp === 'kind' ? 'kind' : 'erwachsen',
    gruppe_id: row.gruppe_id,
  }
}

export async function getMitreisende(db: D1Database): Promise<Mitreisender[]> {
  try {
    const result = await db.prepare(`${MITREISENDE_SELECT} ORDER BY m.name`).all()
    return (result.results || []).map((r) =>
      mapMitreisenderRow(r as unknown as MitreisenderRowRaw)
    )
  } catch (error) {
    console.error('Error fetching mitreisende:', error)
    return []
  }
}

/**
 * Abrufen der Mitreisenden für einen bestimmten Urlaub
 */
export async function getMitreisendeForVacation(db: D1Database, vacationId: string): Promise<Mitreisender[]> {
  try {
    const result = await db
      .prepare(`
        SELECT m.*, u.email as user_email, u.role as user_role,
               g.name as gruppe_name, g.urlaub_standard_mitnehmen,
               um.transport_id as sitz_transport_id
        FROM mitreisende m
        INNER JOIN urlaub_mitreisende um ON m.id = um.mitreisender_id
        LEFT JOIN users u ON m.user_id = u.id
        LEFT JOIN mitreisenden_gruppe g ON m.gruppe_id = g.id
        WHERE um.urlaub_id = ?
        ORDER BY m.name
      `)
      .bind(vacationId)
      .all()
    return (result.results || []).map((r) =>
      mapMitreisenderRow(r as unknown as MitreisenderRowRaw)
    )
  } catch (error) {
    console.error('Error fetching mitreisende for vacation:', error)
    return []
  }
}

/**
 * Erstellen eines neuen Mitreisenden
 */
export async function createMitreisender(
  db: D1Database,
  name: string,
  options: {
    userId?: string | null
    isDefaultMember?: boolean
    gruppeId?: string | null
    personentyp?: Personentyp
    farbe?: string | null
    koerpergewicht?: number | null
  } = {}
): Promise<string | null> {
  try {
    const id = crypto.randomUUID()
    let gruppeId = options.gruppeId ?? null
    if (!gruppeId) {
      gruppeId = await resolveDefaultGruppeId(db, options.isDefaultMember !== false)
    } else if (!(await mitreisendenGruppeExists(db, gruppeId))) {
      throw new Error('Der gewählte Haushalt existiert nicht.')
    }
    const personentyp = options.personentyp ?? 'erwachsen'
    const defaultGruppe = await resolveDefaultGruppeId(db, true)
    const isDefault = options.isDefaultMember ?? gruppeId === defaultGruppe
    const koerpergewicht =
      options.koerpergewicht != null && Number.isFinite(options.koerpergewicht) && options.koerpergewicht > 0
        ? Number(options.koerpergewicht)
        : null
    await db
      .prepare(
        'INSERT INTO mitreisende (id, name, user_id, is_default_member, farbe, gruppe_id, personentyp, koerpergewicht) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
      )
      .bind(
        id,
        name,
        options.userId || null,
        isDefault ? 1 : 0,
        options.farbe || null,
        gruppeId,
        personentyp,
        koerpergewicht
      )
      .run()
    return id
  } catch (error) {
    console.error('Error creating mitreisender:', error)
    throw error instanceof Error ? error : new Error(String(error))
  }
}

/**
 * Aktualisieren eines Mitreisenden
 */
export async function updateMitreisender(
  db: D1Database,
  id: string,
  name: string,
  options: {
    userId?: string | null
    isDefaultMember?: boolean
    gruppeId?: string | null
    personentyp?: Personentyp
    farbe?: string | null
    koerpergewicht?: number | null
  } = {}
): Promise<boolean> {
  try {
    const fields: string[] = ['name = ?', 'user_id = ?', 'farbe = ?']
    const values: (string | number | null)[] = [
      name,
      options.userId ?? null,
      options.farbe ?? null,
    ]

    if (options.isDefaultMember !== undefined) {
      fields.push('is_default_member = ?')
      values.push(options.isDefaultMember ? 1 : 0)
    }
    if (options.gruppeId !== undefined) {
      if (options.gruppeId !== null && !(await mitreisendenGruppeExists(db, options.gruppeId))) {
        throw new Error('Der gewählte Haushalt existiert nicht.')
      }
      fields.push('gruppe_id = ?')
      values.push(options.gruppeId)
    }
    if (options.personentyp !== undefined) {
      fields.push('personentyp = ?')
      values.push(options.personentyp)
    }
    if (options.koerpergewicht !== undefined) {
      fields.push('koerpergewicht = ?')
      values.push(
        options.koerpergewicht != null &&
          Number.isFinite(options.koerpergewicht) &&
          options.koerpergewicht > 0
          ? Number(options.koerpergewicht)
          : null
      )
    }

    values.push(id)
    await db
      .prepare(`UPDATE mitreisende SET ${fields.join(', ')} WHERE id = ?`)
      .bind(...values)
      .run()
    return true
  } catch (error) {
    console.error('Error updating mitreisender:', error)
    throw error instanceof Error ? error : new Error(String(error))
  }
}

/**
 * Löschen eines Mitreisenden
 */
export async function deleteMitreisender(db: D1Database, id: string): Promise<boolean> {
  try {
    await db.prepare('DELETE FROM mitreisende WHERE id = ?').bind(id).run()
    return true
  } catch (error) {
    console.error('Error deleting mitreisender:', error)
    return false
  }
}

/**
 * Hinzufügen eines Mitreisenden zu einem Urlaub
 */
export async function addMitreisenderToVacation(
  db: D1Database,
  vacationId: string,
  mitreisenderId: string
): Promise<boolean> {
  try {
    await db
      .prepare('INSERT OR IGNORE INTO urlaub_mitreisende (urlaub_id, mitreisender_id) VALUES (?, ?)')
      .bind(vacationId, mitreisenderId)
      .run()
    return true
  } catch (error) {
    console.error('Error adding mitreisender to vacation:', error)
    return false
  }
}

/**
 * Entfernen eines Mitreisenden von einem Urlaub
 */
export async function removeMitreisenderFromVacation(
  db: D1Database,
  vacationId: string,
  mitreisenderId: string
): Promise<boolean> {
  try {
    await db
      .prepare('DELETE FROM urlaub_mitreisende WHERE urlaub_id = ? AND mitreisender_id = ?')
      .bind(vacationId, mitreisenderId)
      .run()
    return true
  } catch (error) {
    console.error('Error removing mitreisender from vacation:', error)
    return false
  }
}

/**
 * Setzen der Mitreisenden für einen Urlaub (ersetzt alle bisherigen).
 * Optional: Sitzfahrzeug pro Person (transport_id).
 */
export async function setMitreisendeForVacation(
  db: D1Database,
  vacationId: string,
  mitreisendeIds: string[],
  sitzTransportByMitreisender?: Record<string, string | null | undefined>
): Promise<boolean> {
  try {
    // Bestehende Sitzplatz-Zuordnungen merken, falls nicht neu übergeben
    const prevSitz = new Map<string, string | null>()
    if (!sitzTransportByMitreisender) {
      const prev = await db
        .prepare(
          'SELECT mitreisender_id, transport_id FROM urlaub_mitreisende WHERE urlaub_id = ?'
        )
        .bind(vacationId)
        .all<{ mitreisender_id: string; transport_id: string | null }>()
      for (const r of prev.results || []) {
        prevSitz.set(r.mitreisender_id, r.transport_id ?? null)
      }
    }

    await db.prepare('DELETE FROM urlaub_mitreisende WHERE urlaub_id = ?').bind(vacationId).run()

    const unique = [...new Set(mitreisendeIds.filter(Boolean))]
    if (unique.length > 0) {
      const stmts = unique.map((mitreisenderId) => {
        const sitz =
          sitzTransportByMitreisender !== undefined
            ? sitzTransportByMitreisender[mitreisenderId] ?? null
            : prevSitz.get(mitreisenderId) ?? null
        return db
          .prepare(
            'INSERT INTO urlaub_mitreisende (urlaub_id, mitreisender_id, transport_id) VALUES (?, ?, ?)'
          )
          .bind(vacationId, mitreisenderId, sitz)
      })
      await db.batch(stmts)
    }

    const gruppeIds = await getTransportGruppeIdsForVacation(db, vacationId)
    await pruneVacationTransportsToGruppen(db, vacationId, gruppeIds)

    return true
  } catch (error) {
    console.error('Error setting mitreisende for vacation:', error)
    return false
  }
}

/**
 * Abrufen der Standard-Mitreisenden für einen Ausrüstungsgegenstand
 */
export async function getStandardMitreisendeForEquipment(
  db: D1Database,
  gegenstandId: string
): Promise<string[]> {
  try {
    const result = await db
      .prepare('SELECT mitreisender_id FROM ausruestungsgegenstaende_standard_mitreisende WHERE gegenstand_id = ?')
      .bind(gegenstandId)
      .all<{ mitreisender_id: string }>()
    return result.results?.map(r => r.mitreisender_id) || []
  } catch (error) {
    console.error('Error fetching standard mitreisende for equipment:', error)
    return []
  }
}

/**
 * Setzen der Standard-Mitreisenden für einen Ausrüstungsgegenstand
 */
export async function setStandardMitreisendeForEquipment(
  db: D1Database,
  gegenstandId: string,
  mitreisendeIds: string[]
): Promise<boolean> {
  try {
    // Erst alle bisherigen Zuordnungen löschen
    await db
      .prepare('DELETE FROM ausruestungsgegenstaende_standard_mitreisende WHERE gegenstand_id = ?')
      .bind(gegenstandId)
      .run()
    
    // Dann neue Zuordnungen hinzufügen
    for (const mitreisenderId of mitreisendeIds) {
      await db
        .prepare('INSERT INTO ausruestungsgegenstaende_standard_mitreisende (gegenstand_id, mitreisender_id) VALUES (?, ?)')
        .bind(gegenstandId, mitreisenderId)
        .run()
    }
    return true
  } catch (error) {
    console.error('Error setting standard mitreisende for equipment:', error)
    return false
  }
}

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

/**
 * Erstellen einer neuen Hauptkategorie
 */
export async function createMainCategory(
  db: D1Database,
  titel: string,
  reihenfolge?: number,
  pauschalgewicht?: number | null,
  pauschal_pro_person?: boolean,
  pauschal_transport_id?: string | null
): Promise<string | null> {
  try {
    const id = crypto.randomUUID()
    const order = reihenfolge ?? 999
    await db
      .prepare(
        'INSERT INTO hauptkategorien (id, titel, reihenfolge, pauschalgewicht, pauschal_pro_person, pauschal_transport_id) VALUES (?, ?, ?, ?, ?, ?)'
      )
      .bind(id, titel, order, pauschalgewicht ?? null, pauschal_pro_person ? 1 : 0, pauschal_transport_id ?? null)
      .run()
    return id
  } catch (error) {
    console.error('Error creating main category:', error)
    return null
  }
}

/**
 * Aktualisieren einer Hauptkategorie
 */
export async function updateMainCategory(
  db: D1Database,
  id: string,
  titel: string,
  reihenfolge?: number,
  pauschalgewicht?: number | null,
  pauschal_pro_person?: boolean,
  pauschal_transport_id?: string | null
): Promise<boolean> {
  try {
    const fields: string[] = ['titel = ?']
    const values: (string | number | null)[] = [titel]
    if (reihenfolge !== undefined) {
      fields.push('reihenfolge = ?')
      values.push(reihenfolge)
    }
    if (pauschalgewicht !== undefined) {
      fields.push('pauschalgewicht = ?')
      values.push(pauschalgewicht)
    }
    if (pauschal_pro_person !== undefined) {
      fields.push('pauschal_pro_person = ?')
      values.push(pauschal_pro_person ? 1 : 0)
    }
    if (pauschal_transport_id !== undefined) {
      fields.push('pauschal_transport_id = ?')
      values.push(pauschal_transport_id)
    }
    values.push(id)
    await db.prepare(`UPDATE hauptkategorien SET ${fields.join(', ')} WHERE id = ?`).bind(...values).run()
    return true
  } catch (error) {
    console.error('Error updating main category:', error)
    return false
  }
}

/**
 * Löschen einer Hauptkategorie
 */
export async function deleteMainCategory(db: D1Database, id: string): Promise<boolean> {
  try {
    // Check if there are categories using this main category
    const categories = await db
      .prepare('SELECT COUNT(*) as count FROM kategorien WHERE hauptkategorie_id = ?')
      .bind(id)
      .first<{ count: number }>()
    
    if (categories && categories.count > 0) {
      throw new Error('Cannot delete main category with existing categories')
    }
    
    await db.prepare('DELETE FROM hauptkategorien WHERE id = ?').bind(id).run()
    return true
  } catch (error) {
    console.error('Error deleting main category:', error)
    return false
  }
}

/**
 * Erstellen einer neuen Kategorie
 */
export async function createCategory(
  db: D1Database,
  titel: string,
  hauptkategorieId: string,
  reihenfolge?: number,
  pauschalgewicht?: number | null,
  pauschal_pro_person?: boolean,
  pauschal_transport_id?: string | null
): Promise<string | null> {
  try {
    const id = crypto.randomUUID()
    const order = reihenfolge ?? 999
    await db
      .prepare(
        'INSERT INTO kategorien (id, titel, hauptkategorie_id, reihenfolge, pauschalgewicht, pauschal_pro_person, pauschal_transport_id) VALUES (?, ?, ?, ?, ?, ?, ?)'
      )
      .bind(
        id,
        titel,
        hauptkategorieId,
        order,
        pauschalgewicht ?? null,
        pauschal_pro_person ? 1 : 0,
        pauschal_transport_id ?? null
      )
      .run()
    return id
  } catch (error) {
    console.error('Error creating category:', error)
    return null
  }
}

/**
 * Aktualisieren einer Kategorie
 */
export async function updateCategory(
  db: D1Database,
  id: string,
  titel: string,
  hauptkategorieId?: string,
  reihenfolge?: number,
  pauschalgewicht?: number | null,
  pauschal_pro_person?: boolean,
  pauschal_transport_id?: string | null
): Promise<boolean> {
  try {
    const fields: string[] = ['titel = ?']
    const values: (string | number | null)[] = [titel]

    if (hauptkategorieId !== undefined) {
      fields.push('hauptkategorie_id = ?')
      values.push(hauptkategorieId)
    }

    if (reihenfolge !== undefined) {
      fields.push('reihenfolge = ?')
      values.push(reihenfolge)
    }

    if (pauschalgewicht !== undefined) {
      fields.push('pauschalgewicht = ?')
      values.push(pauschalgewicht)
    }

    if (pauschal_pro_person !== undefined) {
      fields.push('pauschal_pro_person = ?')
      values.push(pauschal_pro_person ? 1 : 0)
    }

    if (pauschal_transport_id !== undefined) {
      fields.push('pauschal_transport_id = ?')
      values.push(pauschal_transport_id)
    }

    values.push(id)

    await db
      .prepare(`UPDATE kategorien SET ${fields.join(', ')} WHERE id = ?`)
      .bind(...values)
      .run()
    return true
  } catch (error) {
    console.error('Error updating category:', error)
    return false
  }
}

/**
 * Löschen einer Kategorie
 */
export async function deleteCategory(db: D1Database, id: string): Promise<boolean> {
  try {
    // Check if there are equipment items using this category
    const equipment = await db
      .prepare('SELECT COUNT(*) as count FROM ausruestungsgegenstaende WHERE kategorie_id = ?')
      .bind(id)
      .first<{ count: number }>()
    
    if (equipment && equipment.count > 0) {
      throw new Error('Cannot delete category with existing equipment items')
    }
    
    await db.prepare('DELETE FROM kategorien WHERE id = ?').bind(id).run()
    return true
  } catch (error) {
    console.error('Error deleting category:', error)
    return false
  }
}

/**
 * Mitreisende der Gruppen mit urlaub_standard_mitnehmen (Vorauswahl neuer Urlaube)
 */
export async function getDefaultMitreisende(db: D1Database): Promise<Mitreisender[]> {
  try {
    const result = await db
      .prepare(`
        ${MITREISENDE_SELECT}
        WHERE g.urlaub_standard_mitnehmen = 1
        ORDER BY m.name
      `)
      .all()
    return (result.results || []).map((r) =>
      mapMitreisenderRow(r as unknown as MitreisenderRowRaw)
    )
  } catch (error) {
    console.error('Error fetching default mitreisende:', error)
    return []
  }
}

/**
 * ==========================================
 * TAG-VERWALTUNG
 * ==========================================
 */

/**
 * Alle Tag-Kategorien (Sortierung wie in der Verwaltung)
 */
export async function getTagKategorien(db: D1Database): Promise<TagKategorie[]> {
  try {
    const result = await db
      .prepare('SELECT * FROM tag_kategorien ORDER BY reihenfolge, titel')
      .all<TagKategorie>()
    return result.results || []
  } catch (error) {
    console.error('Error fetching tag_kategorien:', error)
    return []
  }
}

/**
 * Tag-Kategorie aktualisieren (z. B. Reihenfolge nach Drag-and-Drop)
 */
export async function updateTagKategorie(
  db: D1Database,
  id: string,
  titel: string,
  reihenfolge: number
): Promise<boolean> {
  try {
    await db
      .prepare('UPDATE tag_kategorien SET titel = ?, reihenfolge = ? WHERE id = ?')
      .bind(titel, reihenfolge, id)
      .run()
    return true
  } catch (error) {
    console.error('Error updating tag_kategorie:', error)
    return false
  }
}

/**
 * Neue Tag-Kategorie anlegen
 */
export async function createTagKategorie(
  db: D1Database,
  titel: string,
  reihenfolge: number
): Promise<string | null> {
  try {
    const id = crypto.randomUUID()
    await db
      .prepare('INSERT INTO tag_kategorien (id, titel, reihenfolge) VALUES (?, ?, ?)')
      .bind(id, titel, reihenfolge)
      .run()
    return id
  } catch (error) {
    console.error('Error creating tag_kategorie:', error)
    return null
  }
}

/**
 * Tag-Kategorie löschen inkl. aller zugehörigen Tags und Ausrüstungs-Zuordnungen
 */
export async function deleteTagKategorie(db: D1Database, id: string): Promise<boolean> {
  try {
    const tagsResult = await db
      .prepare('SELECT id FROM tags WHERE tag_kategorie_id = ?')
      .bind(id)
      .all<{ id: string }>()
    const tagIds = tagsResult.results?.map((r) => r.id) ?? []
    for (const tagId of tagIds) {
      await deleteTag(db, tagId)
    }
    await db.prepare('DELETE FROM tag_kategorien WHERE id = ?').bind(id).run()
    return true
  } catch (error) {
    console.error('Error deleting tag_kategorie:', error)
    return false
  }
}

function rowToTag(row: Record<string, unknown>): Tag {
  return {
    id: String(row.id),
    titel: String(row.titel),
    farbe: row.farbe != null ? String(row.farbe) : null,
    icon: row.icon != null ? String(row.icon) : null,
    beschreibung: row.beschreibung != null ? String(row.beschreibung) : null,
    tag_kategorie_id: String(row.tag_kategorie_id ?? ''),
    reihenfolge: Number(row.reihenfolge ?? 0),
    created_at: String(row.created_at || ''),
  }
}

/**
 * Abrufen aller Tags (nach Tag-Kategorie und Reihenfolge)
 */
export async function getTags(db: D1Database): Promise<Tag[]> {
  try {
    const result = await db
      .prepare(`
        SELECT t.id, t.titel, t.farbe, t.icon, t.beschreibung, t.tag_kategorie_id, t.reihenfolge, t.created_at
        FROM tags t
        INNER JOIN tag_kategorien tk ON t.tag_kategorie_id = tk.id
        ORDER BY tk.reihenfolge, t.reihenfolge, t.titel
      `)
      .all<Record<string, unknown>>()
    const rows = result.results || []
    return rows.map((r) => rowToTag(r))
  } catch (error) {
    console.error('Error fetching tags:', error)
    return []
  }
}

/**
 * Erstellen eines neuen Tags
 */
export async function createTag(
  db: D1Database,
  titel: string,
  tagKategorieId: string,
  reihenfolge: number,
  farbe?: string | null,
  icon?: string | null,
  beschreibung?: string | null
): Promise<string | null> {
  try {
    const id = crypto.randomUUID()
    await db
      .prepare(
        'INSERT INTO tags (id, titel, farbe, icon, beschreibung, tag_kategorie_id, reihenfolge) VALUES (?, ?, ?, ?, ?, ?, ?)'
      )
      .bind(id, titel, farbe || null, icon || null, beschreibung || null, tagKategorieId, reihenfolge)
      .run()
    return id
  } catch (error) {
    console.error('Error creating tag:', error)
    return null
  }
}

/**
 * Aktualisieren eines Tags
 */
export async function updateTag(
  db: D1Database,
  id: string,
  titel: string,
  tagKategorieId: string,
  reihenfolge: number,
  farbe?: string | null,
  icon?: string | null,
  beschreibung?: string | null
): Promise<boolean> {
  try {
    await db
      .prepare(
        'UPDATE tags SET titel = ?, farbe = ?, icon = ?, beschreibung = ?, tag_kategorie_id = ?, reihenfolge = ? WHERE id = ?'
      )
      .bind(titel, farbe || null, icon || null, beschreibung || null, tagKategorieId, reihenfolge, id)
      .run()
    return true
  } catch (error) {
    console.error('Error updating tag:', error)
    return false
  }
}

/**
 * Löschen eines Tags
 */
export async function deleteTag(db: D1Database, id: string): Promise<boolean> {
  try {
    // Erst alle Zuordnungen löschen
    await db
      .prepare('DELETE FROM ausruestungsgegenstaende_tags WHERE tag_id = ?')
      .bind(id)
      .run()
    
    // Dann den Tag selbst löschen
    await db.prepare('DELETE FROM tags WHERE id = ?').bind(id).run()
    return true
  } catch (error) {
    console.error('Error deleting tag:', error)
    return false
  }
}

/**
 * Batch: Alle Tag-Equipment-Zuordnungen in einer Query laden
 * Rückgabe: Map<gegenstand_id, Tag[]>
 */
export async function getAllTagsForEquipment(db: D1Database): Promise<Map<string, Tag[]>> {
  try {
    const result = await db
      .prepare(`
        SELECT at.gegenstand_id,
               t.id, t.titel, t.farbe, t.icon, t.beschreibung, t.tag_kategorie_id, t.reihenfolge, t.created_at
        FROM ausruestungsgegenstaende_tags at
        JOIN tags t ON t.id = at.tag_id
        INNER JOIN tag_kategorien tk ON t.tag_kategorie_id = tk.id
        ORDER BY tk.reihenfolge, t.reihenfolge, t.titel
      `)
      .all<Record<string, unknown>>()
    const rows = result.results || []
    const map = new Map<string, Tag[]>()
    for (const row of rows) {
      const gegenstandId = String(row.gegenstand_id)
      const { gegenstand_id: _g, ...rest } = row
      const tag = rowToTag(rest)
      const existing = map.get(gegenstandId) || []
      existing.push(tag)
      map.set(gegenstandId, existing)
    }
    return map
  } catch (error) {
    console.error('Error fetching all tags for equipment:', error)
    return new Map()
  }
}

/**
 * Batch: Tags für mehrere Ausrüstungsgegenstände laden
 * Rückgabe: Map<gegenstand_id, Tag[]>
 */
export async function getTagsForEquipmentBatch(
  db: D1Database,
  gegenstandIds: string[]
): Promise<Map<string, Tag[]>> {
  if (gegenstandIds.length === 0) return new Map()
  try {
    const placeholders = gegenstandIds.map(() => '?').join(', ')
    const result = await db
      .prepare(`
        SELECT at.gegenstand_id,
               t.id, t.titel, t.farbe, t.icon, t.beschreibung, t.tag_kategorie_id, t.reihenfolge, t.created_at
        FROM ausruestungsgegenstaende_tags at
        JOIN tags t ON t.id = at.tag_id
        INNER JOIN tag_kategorien tk ON t.tag_kategorie_id = tk.id
        WHERE at.gegenstand_id IN (${placeholders})
        ORDER BY tk.reihenfolge, t.reihenfolge, t.titel
      `)
      .bind(...gegenstandIds)
      .all<Record<string, unknown>>()
    const rows = result.results || []
    const map = new Map<string, Tag[]>()
    for (const row of rows) {
      const gegenstandId = String(row.gegenstand_id)
      const { gegenstand_id: _g, ...rest } = row
      const tag = rowToTag(rest)
      const existing = map.get(gegenstandId) || []
      existing.push(tag)
      map.set(gegenstandId, existing)
    }
    return map
  } catch (error) {
    console.error('Error fetching tags for equipment batch:', error)
    return new Map()
  }
}

const D1_MAX_BIND_PARAMS = 99

/**
 * Batch: Standard-Mitreisende für mehrere Ausrüstungsgegenstände laden
 * Rückgabe: Map<gegenstand_id, string[]>
 * Batching bei >99 IDs wegen D1-Parameter-Limit
 */
export async function getStandardMitreisendeForEquipmentBatch(
  db: D1Database,
  gegenstandIds: string[]
): Promise<Map<string, string[]>> {
  if (gegenstandIds.length === 0) return new Map()
  const map = new Map<string, string[]>()
  try {
    for (let i = 0; i < gegenstandIds.length; i += D1_MAX_BIND_PARAMS) {
      const chunk = gegenstandIds.slice(i, i + D1_MAX_BIND_PARAMS)
      const placeholders = chunk.map(() => '?').join(', ')
      const result = await db
        .prepare(`
          SELECT gegenstand_id, mitreisender_id
          FROM ausruestungsgegenstaende_standard_mitreisende
          WHERE gegenstand_id IN (${placeholders})
        `)
        .bind(...chunk)
        .all<{ gegenstand_id: string; mitreisender_id: string }>()
      const rows = result.results || []
      for (const row of rows) {
        const gegenstandId = String(row.gegenstand_id)
        const existing = map.get(gegenstandId) || []
        existing.push(String(row.mitreisender_id))
        map.set(gegenstandId, existing)
      }
    }
    return map
  } catch (error) {
    console.error('Error fetching standard mitreisende for equipment batch:', error)
    return new Map()
  }
}

/**
 * Abrufen der Tags für einen Ausrüstungsgegenstand
 */
export async function getTagsForEquipment(db: D1Database, gegenstandId: string): Promise<Tag[]> {
  try {
    const result = await db
      .prepare(`
        SELECT t.id, t.titel, t.farbe, t.icon, t.beschreibung, t.tag_kategorie_id, t.reihenfolge, t.created_at
        FROM tags t
        INNER JOIN ausruestungsgegenstaende_tags at ON t.id = at.tag_id
        INNER JOIN tag_kategorien tk ON t.tag_kategorie_id = tk.id
        WHERE at.gegenstand_id = ?
        ORDER BY tk.reihenfolge, t.reihenfolge, t.titel
      `)
      .bind(gegenstandId)
      .all<Record<string, unknown>>()
    const rows = result.results || []
    return rows.map((r) => rowToTag(r))
  } catch (error) {
    console.error('Error fetching tags for equipment:', error)
    return []
  }
}

/**
 * Setzen der Tags für einen Ausrüstungsgegenstand (ersetzt alle bisherigen)
 */
export async function setTagsForEquipment(
  db: D1Database,
  gegenstandId: string,
  tagIds: string[]
): Promise<boolean> {
  try {
    // Erst alle bisherigen Zuordnungen löschen
    await db
      .prepare('DELETE FROM ausruestungsgegenstaende_tags WHERE gegenstand_id = ?')
      .bind(gegenstandId)
      .run()
    
    // Dann neue Zuordnungen hinzufügen
    for (const tagId of tagIds) {
      await db
        .prepare('INSERT INTO ausruestungsgegenstaende_tags (gegenstand_id, tag_id) VALUES (?, ?)')
        .bind(gegenstandId, tagId)
        .run()
    }
    
    return true
  } catch (error) {
    console.error('Error setting tags for equipment:', error)
    return false
  }
}

/**
 * Abrufen aller Ausrüstungsgegenstände mit bestimmten Tags
 */
export async function getEquipmentByTags(
  db: D1Database,
  tagIds: string[],
  includeStandard: boolean = true
): Promise<EquipmentItem[]> {
  try {
    let query = `
      SELECT DISTINCT
        a.*,
        k.titel as kategorie_titel,
        h.titel as hauptkategorie_titel,
        t.name as transport_name
      FROM ausruestungsgegenstaende a
      LEFT JOIN kategorien k ON a.kategorie_id = k.id
      LEFT JOIN hauptkategorien h ON k.hauptkategorie_id = h.id
      LEFT JOIN transportmittel t ON a.transport_id = t.id
      WHERE (
    `
    
    if (includeStandard) {
      query += 'a.is_standard = 1'
      if (tagIds.length > 0) {
        query += ' OR '
      }
    }
    
    if (tagIds.length > 0) {
      query += `
        a.id IN (
          SELECT gegenstand_id 
          FROM ausruestungsgegenstaende_tags 
          WHERE tag_id IN (${tagIds.map(() => '?').join(', ')})
        )
      `
    }
    
    query += `) AND a.status NOT IN ('Ausgemustert', 'Fest Installiert') ORDER BY h.reihenfolge, k.reihenfolge, a.was`
    
    const stmt = db.prepare(query)
    const result = await stmt.bind(...tagIds).all<Record<string, unknown>>()
    const rows = result.results || []

    const items: EquipmentItem[] = []
    for (const row of rows) {
      const id = String(row.id)
      const rawTyp = row.mitreisenden_typ
      const mitreisenden_typ = (rawTyp === 'alle' || rawTyp === 'ausgewaehlte' ? rawTyp : 'pauschal') as 'pauschal' | 'alle' | 'ausgewaehlte'
      items.push({
        id,
        was: String(row.was),
        kategorie_id: String(row.kategorie_id),
        kategorie_titel: row.kategorie_titel ? String(row.kategorie_titel) : undefined,
        hauptkategorie_titel: row.hauptkategorie_titel ? String(row.hauptkategorie_titel) : undefined,
        transport_id: row.transport_id ? String(row.transport_id) : null,
        transport_name: row.transport_name ? String(row.transport_name) : undefined,
        einzelgewicht: row.einzelgewicht != null ? Number(row.einzelgewicht) : 0,
        standard_anzahl: row.standard_anzahl != null ? Number(row.standard_anzahl) : 1,
        status: String(row.status || 'Normal'),
        details: row.details ? String(row.details) : '',
        is_standard: !!row.is_standard,
        mitreisenden_typ,
        standard_mitreisende: [], // wird von equipment-by-tags Route per Batch ergänzt
        mengenregel: parseRegel(row.mengenregel as string | null | undefined),
        tags: [],
        links: [],
        created_at: String(row.created_at || ''),
      })
    }
    return items
  } catch (error) {
    console.error('Error fetching equipment by tags:', error)
    return []
  }
}

// --- Auth: Users ---

export async function getUserByEmail(db: D1Database, email: string): Promise<User | null> {
  const row = await db
    .prepare('SELECT * FROM users WHERE email = ?')
    .bind(email.toLowerCase().trim())
    .first<User>()
  return row
}

export async function getUserById(db: D1Database, id: string): Promise<User | null> {
  const row = await db
    .prepare('SELECT * FROM users WHERE id = ?')
    .bind(id)
    .first<User>()
  return row
}

/** Heimatadresse und Koordinaten für den eingeloggten User aktualisieren */
export async function updateUserHomeLocation(
  db: D1Database,
  userId: string,
  data: { heimat_adresse: string | null; heimat_lat: number | null; heimat_lng: number | null }
): Promise<boolean> {
  try {
    await db
      .prepare(
        'UPDATE users SET heimat_adresse = ?, heimat_lat = ?, heimat_lng = ?, updated_at = datetime(\'now\') WHERE id = ?'
      )
      .bind(data.heimat_adresse, data.heimat_lat, data.heimat_lng, userId)
      .run()
    return true
  } catch (error) {
    console.error('Error updating user home location:', error)
    return false
  }
}

function mapPushSettingsRow(row: {
  push_notifications_enabled: number
  push_rastplatz_nearby: number
  push_optimierung_faelligkeit?: number | null
  push_wartung_faellig?: number | null
  push_restzahlung?: number | null
  push_verbrauch_endstand?: number | null
  push_feedback?: number | null
  push_feedback_mode?: string | null
  sub_count: number
}): UserPushSettings & { browserSubscribed: boolean } {
  const mode = row.push_feedback_mode === 'all' ? 'all' : 'done'
  return {
    enabled: row.push_notifications_enabled === 1,
    rastplatzNearby: row.push_rastplatz_nearby !== 0,
    optimierungFaelligkeit: (row.push_optimierung_faelligkeit ?? 1) !== 0,
    wartungFaelligkeit: (row.push_wartung_faellig ?? 1) !== 0,
    restzahlungFaelligkeit: (row.push_restzahlung ?? 1) !== 0,
    verbrauchEndstand: (row.push_verbrauch_endstand ?? 1) !== 0,
    feedbackMeldungen: (row.push_feedback ?? 0) === 1,
    feedbackNotifyMode: mode,
    browserSubscribed: (row.sub_count ?? 0) > 0,
  }
}

export async function getUserPushSettings(
  db: D1Database,
  userId: string
): Promise<(UserPushSettings & { browserSubscribed: boolean }) | null> {
  try {
    try {
      const row = await db
        .prepare(
          `SELECT push_notifications_enabled, push_rastplatz_nearby,
            COALESCE(push_optimierung_faelligkeit, 1) AS push_optimierung_faelligkeit,
            COALESCE(push_wartung_faellig, 1) AS push_wartung_faellig,
            COALESCE(push_restzahlung, 1) AS push_restzahlung,
            COALESCE(push_verbrauch_endstand, 1) AS push_verbrauch_endstand,
            COALESCE(push_feedback, 0) AS push_feedback,
            COALESCE(push_feedback_mode, 'done') AS push_feedback_mode,
            (SELECT COUNT(*) FROM push_subscriptions ps WHERE ps.user_id = users.id) AS sub_count
           FROM users WHERE id = ?`
        )
        .bind(userId)
        .first<{
          push_notifications_enabled: number
          push_rastplatz_nearby: number
          push_optimierung_faelligkeit: number
          push_wartung_faellig: number
          push_restzahlung: number
          push_verbrauch_endstand: number
          push_feedback: number
          push_feedback_mode: string
          sub_count: number
        }>()
      if (!row) return null
      return mapPushSettingsRow(row)
    } catch {
      try {
        const row = await db
          .prepare(
            `SELECT push_notifications_enabled, push_rastplatz_nearby,
              COALESCE(push_optimierung_faelligkeit, 1) AS push_optimierung_faelligkeit,
              COALESCE(push_wartung_faellig, 1) AS push_wartung_faellig,
              COALESCE(push_restzahlung, 1) AS push_restzahlung,
              COALESCE(push_verbrauch_endstand, 1) AS push_verbrauch_endstand,
              (SELECT COUNT(*) FROM push_subscriptions ps WHERE ps.user_id = users.id) AS sub_count
             FROM users WHERE id = ?`
          )
          .bind(userId)
          .first<{
            push_notifications_enabled: number
            push_rastplatz_nearby: number
            push_optimierung_faelligkeit: number
            push_wartung_faellig: number
            push_restzahlung: number
            push_verbrauch_endstand: number
            sub_count: number
          }>()
        if (!row) return null
        return mapPushSettingsRow(row)
      } catch {
        try {
          const row = await db
            .prepare(
              `SELECT push_notifications_enabled, push_rastplatz_nearby,
                COALESCE(push_optimierung_faelligkeit, 1) AS push_optimierung_faelligkeit,
                COALESCE(push_wartung_faellig, 1) AS push_wartung_faellig,
                COALESCE(push_restzahlung, 1) AS push_restzahlung,
                (SELECT COUNT(*) FROM push_subscriptions ps WHERE ps.user_id = users.id) AS sub_count
               FROM users WHERE id = ?`
            )
            .bind(userId)
            .first<{
              push_notifications_enabled: number
              push_rastplatz_nearby: number
              push_optimierung_faelligkeit: number
              push_wartung_faellig: number
              push_restzahlung: number
              sub_count: number
            }>()
          if (!row) return null
          return mapPushSettingsRow(row)
        } catch {
          try {
            const row = await db
              .prepare(
                `SELECT push_notifications_enabled, push_rastplatz_nearby,
                  COALESCE(push_optimierung_faelligkeit, 1) AS push_optimierung_faelligkeit,
                  (SELECT COUNT(*) FROM push_subscriptions ps WHERE ps.user_id = users.id) AS sub_count
                 FROM users WHERE id = ?`
              )
              .bind(userId)
              .first<{
                push_notifications_enabled: number
                push_rastplatz_nearby: number
                push_optimierung_faelligkeit: number
                sub_count: number
              }>()
            if (!row) return null
            return mapPushSettingsRow(row)
          } catch {
            // Migration 0039 noch nicht angewendet
            const row = await db
              .prepare(
                `SELECT push_notifications_enabled, push_rastplatz_nearby,
                  (SELECT COUNT(*) FROM push_subscriptions ps WHERE ps.user_id = users.id) AS sub_count
                 FROM users WHERE id = ?`
              )
              .bind(userId)
              .first<{
                push_notifications_enabled: number
                push_rastplatz_nearby: number
                sub_count: number
              }>()
            if (!row) return null
            return mapPushSettingsRow(row)
          }
        }
      }
    }
  } catch (error) {
    console.error('Error fetching user push settings:', error)
    return null
  }
}

export async function updateUserPushSettings(
  db: D1Database,
  userId: string,
  settings: UserPushSettings
): Promise<boolean> {
  const mode = settings.feedbackNotifyMode === 'all' ? 'all' : 'done'
  try {
    try {
      await db
        .prepare(
          `UPDATE users SET
            push_notifications_enabled = ?,
            push_rastplatz_nearby = ?,
            push_optimierung_faelligkeit = ?,
            push_wartung_faellig = ?,
            push_restzahlung = ?,
            push_verbrauch_endstand = ?,
            push_feedback = ?,
            push_feedback_mode = ?,
            updated_at = datetime('now')
           WHERE id = ?`
        )
        .bind(
          settings.enabled ? 1 : 0,
          settings.rastplatzNearby ? 1 : 0,
          settings.optimierungFaelligkeit ? 1 : 0,
          settings.wartungFaelligkeit ? 1 : 0,
          settings.restzahlungFaelligkeit ? 1 : 0,
          settings.verbrauchEndstand ? 1 : 0,
          settings.feedbackMeldungen ? 1 : 0,
          mode,
          userId
        )
        .run()
      return true
    } catch {
      try {
        await db
          .prepare(
            `UPDATE users SET
              push_notifications_enabled = ?,
              push_rastplatz_nearby = ?,
              push_optimierung_faelligkeit = ?,
              push_wartung_faellig = ?,
              push_restzahlung = ?,
              push_verbrauch_endstand = ?,
              updated_at = datetime('now')
             WHERE id = ?`
          )
          .bind(
            settings.enabled ? 1 : 0,
            settings.rastplatzNearby ? 1 : 0,
            settings.optimierungFaelligkeit ? 1 : 0,
            settings.wartungFaelligkeit ? 1 : 0,
            settings.restzahlungFaelligkeit ? 1 : 0,
            settings.verbrauchEndstand ? 1 : 0,
            userId
          )
          .run()
        return true
      } catch {
        try {
          await db
            .prepare(
              `UPDATE users SET
                push_notifications_enabled = ?,
                push_rastplatz_nearby = ?,
                push_optimierung_faelligkeit = ?,
                push_wartung_faellig = ?,
                push_restzahlung = ?,
                updated_at = datetime('now')
               WHERE id = ?`
            )
            .bind(
              settings.enabled ? 1 : 0,
              settings.rastplatzNearby ? 1 : 0,
              settings.optimierungFaelligkeit ? 1 : 0,
              settings.wartungFaelligkeit ? 1 : 0,
              settings.restzahlungFaelligkeit ? 1 : 0,
              userId
            )
            .run()
          return true
        } catch {
          try {
            await db
              .prepare(
                `UPDATE users SET
                  push_notifications_enabled = ?,
                  push_rastplatz_nearby = ?,
                  push_optimierung_faelligkeit = ?,
                  updated_at = datetime('now')
                 WHERE id = ?`
              )
              .bind(
                settings.enabled ? 1 : 0,
                settings.rastplatzNearby ? 1 : 0,
                settings.optimierungFaelligkeit ? 1 : 0,
                userId
              )
              .run()
            return true
          } catch {
            // Migration 0039 noch nicht angewendet – ohne Optimierungs-Spalte speichern
            await db
              .prepare(
                `UPDATE users SET
                  push_notifications_enabled = ?,
                  push_rastplatz_nearby = ?,
                  updated_at = datetime('now')
                 WHERE id = ?`
              )
              .bind(settings.enabled ? 1 : 0, settings.rastplatzNearby ? 1 : 0, userId)
              .run()
            return true
          }
        }
      }
    }
  } catch (error) {
    console.error('Error updating user push settings:', error)
    return false
  }
}

export async function markVerbrauchEndstandPushSent(
  db: D1Database,
  urlaubId: string
): Promise<void> {
  try {
    await db
      .prepare(
        `UPDATE urlaube SET push_verbrauch_endstand_sent = 1, updated_at = datetime('now') WHERE id = ?`
      )
      .bind(urlaubId)
      .run()
  } catch (error) {
    console.error('Error markVerbrauchEndstandPushSent:', error)
  }
}

export async function isVerbrauchEndstandPushSent(
  db: D1Database,
  urlaubId: string
): Promise<boolean> {
  try {
    const row = await db
      .prepare(
        `SELECT COALESCE(push_verbrauch_endstand_sent, 0) AS sent FROM urlaube WHERE id = ?`
      )
      .bind(urlaubId)
      .first<{ sent: number }>()
    return (row?.sent ?? 0) !== 0
  } catch {
    return false
  }
}

export async function getUserReiseGpsMode(
  db: D1Database,
  userId: string
): Promise<ReiseGpsMode | null> {
  try {
    const row = await db
      .prepare('SELECT reise_gps_mode FROM users WHERE id = ?')
      .bind(userId)
      .first<{ reise_gps_mode: string | null }>()
    if (!row) return null
    return parseReiseGpsMode(row.reise_gps_mode ?? DEFAULT_REISE_GPS_MODE)
  } catch (error) {
    console.error('Error fetching user reise gps mode:', error)
    return null
  }
}

export async function updateUserReiseGpsMode(
  db: D1Database,
  userId: string,
  mode: ReiseGpsMode
): Promise<boolean> {
  try {
    await db
      .prepare(
        `UPDATE users SET reise_gps_mode = ?, updated_at = datetime('now') WHERE id = ?`
      )
      .bind(mode, userId)
      .run()
    return true
  } catch (error) {
    console.error('Error updating user reise gps mode:', error)
    return false
  }
}

export async function getUsersCount(db: D1Database): Promise<number> {
  const r = await db.prepare('SELECT COUNT(*) as c FROM users').first<{ c: number }>()
  return r?.c ?? 0
}

// --- Campingplätze & Routen-Cache ---

/** Alle (nicht archivierten) Campingplätze abrufen, optional inkl. Archiv */
export async function getCampingplaetze(
  db: D1Database,
  options?: { includeArchived?: boolean }
): Promise<Campingplatz[]> {
  try {
    const includeArchived = options?.includeArchived ?? false
    const baseFrom = `FROM campingplaetze c
      LEFT JOIN campingplatz_fotos cf ON cf.campingplatz_id = c.id AND cf.is_cover = 1`
    const query = includeArchived
      ? `SELECT c.*, cf.id AS cover_foto_id, cf.r2_object_key AS cover_r2_object_key,
         cf.google_photo_name AS cover_google_photo_name ${baseFrom}
         ORDER BY c.land, c.bundesland, c.ort, c.name`
      : `SELECT c.*, cf.id AS cover_foto_id, cf.r2_object_key AS cover_r2_object_key,
         cf.google_photo_name AS cover_google_photo_name ${baseFrom}
         WHERE c.is_archived = 0
         ORDER BY c.land, c.bundesland, c.ort, c.name`
    const result = await db.prepare(query).all<Record<string, unknown>>()
    const rows = result.results || []
    return rows.map((row) => mapCampingplatzRow(row))
  } catch (error) {
    console.error('Error fetching campingplaetze:', error)
    return []
  }
}

/** Anzahl Urlaube je Campingplatz (DISTINCT urlaub_id), inkl. beliebiger Zuordnungen */
export async function getUrlaubCountByCampingplatzIds(
  db: D1Database,
  ids: string[]
): Promise<Record<string, number>> {
  if (ids.length === 0) return {}
  try {
    const placeholders = ids.map(() => '?').join(',')
    const result = await db
      .prepare(
        `SELECT uc.campingplatz_id AS id, COUNT(DISTINCT uc.urlaub_id) AS c
         FROM urlaub_campingplaetze uc
         INNER JOIN urlaube u ON u.id = uc.urlaub_id
         WHERE uc.campingplatz_id IN (${placeholders})
         GROUP BY uc.campingplatz_id`
      )
      .bind(...ids)
      .all<{ id: string; c: number }>()
    const map: Record<string, number> = {}
    for (const row of result.results || []) {
      map[row.id] = row.c
    }
    return map
  } catch (error) {
    console.error('Error counting urlaube per campingplatz:', error)
    return {}
  }
}

export async function getUrlaubCountForCampingplatz(
  db: D1Database,
  campingplatzId: string
): Promise<number> {
  try {
    const row = await db
      .prepare(
        `SELECT COUNT(DISTINCT uc.urlaub_id) AS c
         FROM urlaub_campingplaetze uc
         INNER JOIN urlaube u ON u.id = uc.urlaub_id
         WHERE uc.campingplatz_id = ?`
      )
      .bind(campingplatzId)
      .first<{ c: number }>()
    return row?.c ?? 0
  } catch (error) {
    console.error('Error counting urlaube for campingplatz:', error)
    return 0
  }
}

export async function getCampingplatzById(
  db: D1Database,
  id: string
): Promise<Campingplatz | null> {
  try {
    const row = await db
      .prepare(
        `SELECT c.*, cf.id AS cover_foto_id, cf.r2_object_key AS cover_r2_object_key,
         cf.google_photo_name AS cover_google_photo_name
         FROM campingplaetze c
         LEFT JOIN campingplatz_fotos cf ON cf.campingplatz_id = c.id AND cf.is_cover = 1
         WHERE c.id = ?`
      )
      .bind(id)
      .first<Record<string, unknown>>()
    if (!row) return null
    return mapCampingplatzRow(row)
  } catch (error) {
    console.error('Error fetching campingplatz by id:', error)
    return null
  }
}

export async function getCampingplatzFotos(
  db: D1Database,
  campingplatzId: string
): Promise<CampingplatzFoto[]> {
  try {
    const result = await db
      .prepare(
        `SELECT * FROM campingplatz_fotos WHERE campingplatz_id = ?
         ORDER BY sort_index ASC, created_at ASC`
      )
      .bind(campingplatzId)
      .all<Record<string, unknown>>()
    const rows = result.results || []
    return rows.map((row) => mapCampingplatzFotoRow(row))
  } catch (error) {
    console.error('Error fetching campingplatz fotos:', error)
    return []
  }
}

export async function getCampingplatzFotoById(
  db: D1Database,
  fotoId: string
): Promise<CampingplatzFoto | null> {
  try {
    const row = await db
      .prepare('SELECT * FROM campingplatz_fotos WHERE id = ?')
      .bind(fotoId)
      .first<Record<string, unknown>>()
    if (!row) return null
    return mapCampingplatzFotoRow(row)
  } catch (error) {
    console.error('Error fetching campingplatz foto:', error)
    return null
  }
}

export async function listCampingplatzFotosWithR2Keys(db: D1Database): Promise<CampingplatzFoto[]> {
  try {
    const result = await db
      .prepare(
        `SELECT * FROM campingplatz_fotos
         WHERE r2_object_key IS NOT NULL AND length(trim(r2_object_key)) > 0`
      )
      .all<Record<string, unknown>>()
    const rows = result.results || []
    return rows.map((row) => mapCampingplatzFotoRow(row))
  } catch (error) {
    console.error('Error listing campingplatz fotos with R2:', error)
    return []
  }
}

export async function syncCampingplatzPhotoNameFromCover(
  db: D1Database,
  campingplatzId: string
): Promise<void> {
  try {
    const cover = await db
      .prepare(
        `SELECT google_photo_name FROM campingplatz_fotos
         WHERE campingplatz_id = ? AND is_cover = 1 LIMIT 1`
      )
      .bind(campingplatzId)
      .first<{ google_photo_name: string | null }>()
    const name = cover?.google_photo_name != null ? String(cover.google_photo_name) : null
    await db
      .prepare(
        `UPDATE campingplaetze SET photo_name = ?, updated_at = datetime('now') WHERE id = ?`
      )
      .bind(name, campingplatzId)
      .run()
  } catch (error) {
    console.error('Error syncing photo_name from cover:', error)
  }
}

export async function createCampingplatzFoto(
  db: D1Database,
  opts: {
    campingplatz_id: string
    source: 'google' | 'upload'
    google_photo_name?: string | null
    google_attributions?: string[] | null
    r2_object_key?: string | null
    content_type?: string
    /** Wenn true, wird dieses Foto zum Cover (andere Cover werden zurückgesetzt). */
    setAsCover?: boolean
  }
): Promise<CampingplatzFoto | null> {
  try {
    const countRow = await db
      .prepare(
        `SELECT COUNT(*) as n FROM campingplatz_fotos WHERE campingplatz_id = ?`
      )
      .bind(opts.campingplatz_id)
      .first<{ n: number }>()
    const n = Number(countRow?.n ?? 0)
    const makeCover = opts.setAsCover === true || n === 0

    if (makeCover) {
      await db
        .prepare(
          `UPDATE campingplatz_fotos SET is_cover = 0 WHERE campingplatz_id = ?`
        )
        .bind(opts.campingplatz_id)
        .run()
    }

    const id = crypto.randomUUID()
    const sortIndex = n
    const attrsJson =
      opts.google_attributions && opts.google_attributions.length
        ? JSON.stringify(opts.google_attributions)
        : null

    await db
      .prepare(
        `INSERT INTO campingplatz_fotos (
          id, campingplatz_id, sort_index, is_cover, source,
          google_photo_name, r2_object_key, content_type, google_attributions_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        id,
        opts.campingplatz_id,
        sortIndex,
        makeCover ? 1 : 0,
        opts.source,
        opts.google_photo_name ?? null,
        opts.r2_object_key ?? null,
        opts.content_type ?? 'image/jpeg',
        attrsJson
      )
      .run()

    await syncCampingplatzPhotoNameFromCover(db, opts.campingplatz_id)
    return getCampingplatzFotoById(db, id)
  } catch (error) {
    console.error('Error creating campingplatz foto:', error)
    return null
  }
}

export async function updateCampingplatzFotoR2(
  db: D1Database,
  fotoId: string,
  r2_object_key: string,
  content_type?: string
): Promise<CampingplatzFoto | null> {
  try {
    await db
      .prepare(
        `UPDATE campingplatz_fotos SET r2_object_key = ?,
         content_type = COALESCE(?, content_type)
         WHERE id = ?`
      )
      .bind(r2_object_key, content_type ?? null, fotoId)
      .run()
    return getCampingplatzFotoById(db, fotoId)
  } catch (error) {
    console.error('Error updating campingplatz foto r2:', error)
    return null
  }
}

export async function setCampingplatzCoverFoto(
  db: D1Database,
  campingplatzId: string,
  fotoId: string
): Promise<boolean> {
  try {
    const exists = await db
      .prepare(
        `SELECT 1 FROM campingplatz_fotos WHERE id = ? AND campingplatz_id = ? LIMIT 1`
      )
      .bind(fotoId, campingplatzId)
      .first()
    if (!exists) return false

    await db
      .prepare(`UPDATE campingplatz_fotos SET is_cover = 0 WHERE campingplatz_id = ?`)
      .bind(campingplatzId)
      .run()
    await db
      .prepare(`UPDATE campingplatz_fotos SET is_cover = 1 WHERE id = ?`)
      .bind(fotoId)
      .run()
    await syncCampingplatzPhotoNameFromCover(db, campingplatzId)
    return true
  } catch (error) {
    console.error('Error setting cover foto:', error)
    return false
  }
}

export async function reorderCampingplatzFotos(
  db: D1Database,
  campingplatzId: string,
  orderedIds: string[]
): Promise<boolean> {
  try {
    for (let i = 0; i < orderedIds.length; i++) {
      const fid = orderedIds[i]
      await db
        .prepare(
          `UPDATE campingplatz_fotos SET sort_index = ?
           WHERE id = ? AND campingplatz_id = ?`
        )
        .bind(i, fid, campingplatzId)
        .run()
    }
    return true
  } catch (error) {
    console.error('Error reordering campingplatz fotos:', error)
    return false
  }
}

export async function deleteCampingplatzFoto(
  db: D1Database,
  campingplatzId: string,
  fotoId: string
): Promise<{ deleted: boolean; wasCover: boolean; r2_object_key: string | null }> {
  try {
    const row = await db
      .prepare(
        `SELECT is_cover, r2_object_key FROM campingplatz_fotos
         WHERE id = ? AND campingplatz_id = ?`
      )
      .bind(fotoId, campingplatzId)
      .first<{ is_cover: number; r2_object_key: string | null }>()
    if (!row) return { deleted: false, wasCover: false, r2_object_key: null }

    const wasCover = !!(row.is_cover ?? 0)
    const r2Key = row.r2_object_key != null ? String(row.r2_object_key) : null

    await db.prepare('DELETE FROM campingplatz_fotos WHERE id = ?').bind(fotoId).run()

    if (wasCover) {
      const next = await db
        .prepare(
          `SELECT id FROM campingplatz_fotos WHERE campingplatz_id = ?
           ORDER BY sort_index ASC, created_at ASC LIMIT 1`
        )
        .bind(campingplatzId)
        .first<{ id: string }>()
      if (next?.id) {
        await db
          .prepare(`UPDATE campingplatz_fotos SET is_cover = 1 WHERE id = ?`)
          .bind(next.id)
          .run()
      }
    }

    await syncCampingplatzPhotoNameFromCover(db, campingplatzId)
    return { deleted: true, wasCover, r2_object_key: r2Key }
  } catch (error) {
    console.error('Error deleting campingplatz foto:', error)
    return { deleted: false, wasCover: false, r2_object_key: null }
  }
}

export async function createCampingplatz(
  db: D1Database,
  data: {
    name: string
    land: string
    bundesland?: string | null
    ort: string
    webseite?: string | null
    video_link?: string | null
    platz_typ: CampingplatzTyp
    pros?: string[]
    cons?: string[]
    adresse?: string | null
    lat?: number | null
    lng?: number | null
    photo_name?: string | null
    aufwunschliste?: boolean
    top_favorit?: boolean
    google_place_id?: string | null
    telefon?: string | null
    oeffnungszeiten?: string | null
    platzplan_url?: string | null
    platzplan_url_vorlage?: string | null
    platzplan_hinweis?: string | null
  }
): Promise<Campingplatz | null> {
  try {
    const id = crypto.randomUUID()
    const auf = data.aufwunschliste !== false ? 1 : 0
    const top = data.top_favorit ? 1 : 0
    await db
      .prepare(
        `INSERT INTO campingplaetze 
         (id, name, land, bundesland, ort, webseite, video_link, platz_typ, pros, cons, adresse, lat, lng, photo_name, aufwunschliste, top_favorit, google_place_id, telefon, oeffnungszeiten, platzplan_url, platzplan_url_vorlage, platzplan_hinweis, daten_geprueft_am) 
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))`
      )
      .bind(
        id,
        data.name,
        data.land,
        data.bundesland ?? null,
        data.ort,
        data.webseite ?? null,
        data.video_link ?? null,
        data.platz_typ,
        JSON.stringify(data.pros ?? []),
        JSON.stringify(data.cons ?? []),
        data.adresse ?? null,
        data.lat ?? null,
        data.lng ?? null,
        data.photo_name ?? null,
        auf,
        top,
        data.google_place_id ?? null,
        data.telefon ?? null,
        data.oeffnungszeiten ?? null,
        data.platzplan_url ?? null,
        data.platzplan_url_vorlage ?? null,
        data.platzplan_hinweis ?? null
      )
      .run()
    return getCampingplatzById(db, id)
  } catch (error) {
    console.error('Error creating campingplatz:', error)
    return null
  }
}

export async function updateCampingplatz(
  db: D1Database,
  id: string,
  updates: Partial<{
    name: string
    land: string
    bundesland: string | null
    ort: string
    webseite: string | null
    video_link: string | null
    platz_typ: CampingplatzTyp
    pros: string[]
    cons: string[]
    adresse: string | null
    lat: number | null
    lng: number | null
    photo_name: string | null
    is_archived: boolean
    aufwunschliste: boolean
    top_favorit: boolean
    platzplan_url: string | null
    platzplan_url_vorlage: string | null
    platzplan_hinweis: string | null
    google_place_id: string | null
    telefon: string | null
    oeffnungszeiten: string | null
  }>
): Promise<Campingplatz | null> {
  try {
    const fields: string[] = []
    const values: (string | number | null)[] = []

    if (updates.name !== undefined) {
      fields.push('name = ?')
      values.push(updates.name)
    }
    if (updates.land !== undefined) {
      fields.push('land = ?')
      values.push(updates.land)
    }
    if (updates.bundesland !== undefined) {
      fields.push('bundesland = ?')
      values.push(updates.bundesland)
    }
    if (updates.ort !== undefined) {
      fields.push('ort = ?')
      values.push(updates.ort)
    }
    if (updates.webseite !== undefined) {
      fields.push('webseite = ?')
      values.push(updates.webseite)
    }
    if (updates.video_link !== undefined) {
      fields.push('video_link = ?')
      values.push(updates.video_link)
    }
    if (updates.platz_typ !== undefined) {
      fields.push('platz_typ = ?')
      values.push(updates.platz_typ)
    }
    if (updates.pros !== undefined) {
      fields.push('pros = ?')
      values.push(JSON.stringify(updates.pros ?? []))
    }
    if (updates.cons !== undefined) {
      fields.push('cons = ?')
      values.push(JSON.stringify(updates.cons ?? []))
    }
    if (updates.adresse !== undefined) {
      fields.push('adresse = ?')
      values.push(updates.adresse)
    }
    if (updates.lat !== undefined) {
      fields.push('lat = ?')
      values.push(updates.lat)
    }
    if (updates.lng !== undefined) {
      fields.push('lng = ?')
      values.push(updates.lng)
    }
    if (updates.photo_name !== undefined) {
      fields.push('photo_name = ?')
      values.push(updates.photo_name)
    }
    if (updates.is_archived !== undefined) {
      fields.push('is_archived = ?')
      values.push(updates.is_archived ? 1 : 0)
    }
    if (updates.aufwunschliste !== undefined) {
      fields.push('aufwunschliste = ?')
      values.push(updates.aufwunschliste ? 1 : 0)
    }
    if (updates.top_favorit !== undefined) {
      fields.push('top_favorit = ?')
      values.push(updates.top_favorit ? 1 : 0)
    }
    if (updates.platzplan_url !== undefined) {
      fields.push('platzplan_url = ?')
      values.push(updates.platzplan_url)
    }
    if (updates.platzplan_url_vorlage !== undefined) {
      fields.push('platzplan_url_vorlage = ?')
      values.push(updates.platzplan_url_vorlage)
    }
    if (updates.platzplan_hinweis !== undefined) {
      fields.push('platzplan_hinweis = ?')
      values.push(updates.platzplan_hinweis)
    }
    if (updates.google_place_id !== undefined) {
      fields.push('google_place_id = ?')
      values.push(updates.google_place_id)
    }
    if (updates.telefon !== undefined) {
      fields.push('telefon = ?')
      values.push(updates.telefon)
    }
    if (updates.oeffnungszeiten !== undefined) {
      fields.push('oeffnungszeiten = ?')
      values.push(updates.oeffnungszeiten)
    }

    if (fields.length === 0) {
      return getCampingplatzById(db, id)
    }

    fields.push('updated_at = datetime(\'now\')')
    values.push(id)

    const query = `UPDATE campingplaetze SET ${fields.join(', ')} WHERE id = ?`
    await db.prepare(query).bind(...values).run()
    return getCampingplatzById(db, id)
  } catch (error) {
    console.error('Error updating campingplatz:', error)
    return null
  }
}

export async function deleteCampingplatz(db: D1Database, id: string): Promise<boolean> {
  try {
    await db.prepare('DELETE FROM campingplaetze WHERE id = ?').bind(id).run()
    return true
  } catch (error) {
    console.error('Error deleting campingplatz:', error)
    return false
  }
}

export async function archiveCampingplatz(
  db: D1Database,
  id: string
): Promise<boolean> {
  try {
    await db
      .prepare(
        'UPDATE campingplaetze SET is_archived = 1, updated_at = datetime(\'now\') WHERE id = ?'
      )
      .bind(id)
      .run()
    return true
  } catch (error) {
    console.error('Error archiving campingplatz:', error)
    return false
  }
}

// Verknüpfung Urlaube <-> Campingplätze
/**
 * Liefert die einem Urlaub zugeordneten Campingplätze – dedupliziert (jeder Platz nur einmal),
 * sortiert nach dem frühesten Aufenthaltsbeginn. Für Listen- und Kartendarstellung.
 */
export async function getCampingplaetzeForVacation(
  db: D1Database,
  vacationId: string
): Promise<Campingplatz[]> {
  try {
    const result = await db
      .prepare(
        `SELECT c.*, cf.id AS cover_foto_id, cf.r2_object_key AS cover_r2_object_key,
         cf.google_photo_name AS cover_google_photo_name,
         MIN(uc.start_datum) AS first_start,
         MIN(COALESCE(uc.sort_index, 999999)) AS min_sort
         FROM urlaub_campingplaetze uc
         JOIN campingplaetze c ON uc.campingplatz_id = c.id
         LEFT JOIN campingplatz_fotos cf ON cf.campingplatz_id = c.id AND cf.is_cover = 1
         WHERE uc.urlaub_id = ?
         GROUP BY c.id
         ORDER BY (first_start IS NULL), first_start, min_sort, c.land, c.bundesland, c.ort, c.name`
      )
      .bind(vacationId)
      .all<Record<string, unknown>>()
    const rows = result.results || []
    return rows.map((row) => mapCampingplatzRow(row))
  } catch (error) {
    console.error('Error fetching campingplaetze for vacation:', error)
    return []
  }
}

/**
 * Liefert alle Campingplatz-Aufenthalte (Stays) eines Urlaubs inkl. Dauer,
 * sortiert nach Startdatum (ohne Datum zuletzt). Mehrfachzuordnungen bleiben als
 * separate Einträge erhalten.
 */
function mapVacationCampingStayRow(
  row: Record<string, unknown>,
  withBookingFields: boolean
): VacationCampingStay {
  return {
    id: String(row.stay_id),
    urlaub_id: String(row.stay_urlaub_id),
    campingplatz_id: String(row.stay_campingplatz_id),
    start_datum: row.stay_start != null ? String(row.stay_start) : null,
    end_datum: row.stay_end != null ? String(row.stay_end) : null,
    sort_index: row.stay_sort != null ? Number(row.stay_sort) : null,
    notizen: row.stay_notizen != null ? String(row.stay_notizen) : null,
    platznummer:
      withBookingFields && row.stay_platznummer != null
        ? String(row.stay_platznummer)
        : null,
    buchungsnummer:
      withBookingFields && row.stay_buchungsnummer != null
        ? String(row.stay_buchungsnummer)
        : null,
    buchungsstatus:
      withBookingFields && row.stay_buchungsstatus != null
        ? String(row.stay_buchungsstatus)
        : null,
    checkin_zeit:
      withBookingFields && row.stay_checkin_zeit != null
        ? String(row.stay_checkin_zeit)
        : null,
    checkout_zeit:
      withBookingFields && row.stay_checkout_zeit != null
        ? String(row.stay_checkout_zeit)
        : null,
    zugangscode:
      withBookingFields && row.stay_zugangscode != null
        ? String(row.stay_zugangscode)
        : null,
    unterkunftstyp:
      withBookingFields && row.stay_unterkunftstyp != null
        ? String(row.stay_unterkunftstyp)
        : null,
    preis_gesamt:
      withBookingFields && row.stay_preis_gesamt != null
        ? Number(row.stay_preis_gesamt)
        : null,
    waehrung:
      withBookingFields && row.stay_waehrung != null ? String(row.stay_waehrung) : null,
    anzahlung_betrag:
      withBookingFields && row.stay_anzahlung_betrag != null
        ? Number(row.stay_anzahlung_betrag)
        : null,
    restzahlung_faellig_am:
      withBookingFields && row.stay_restzahlung_faellig_am != null
        ? String(row.stay_restzahlung_faellig_am)
        : null,
    buchungsdatum:
      withBookingFields && row.stay_buchungsdatum != null
        ? String(row.stay_buchungsdatum)
        : null,
    stornierungsfrist:
      withBookingFields && row.stay_stornierungsfrist != null
        ? String(row.stay_stornierungsfrist)
        : null,
    extras_json:
      withBookingFields && row.stay_extras_json != null
        ? String(row.stay_extras_json)
        : null,
    kontakt_platz:
      withBookingFields && row.stay_kontakt_platz != null
        ? String(row.stay_kontakt_platz)
        : null,
    notizen_buchung:
      withBookingFields && row.stay_notizen_buchung != null
        ? String(row.stay_notizen_buchung)
        : null,
    buchung_abreise_extra_tag:
      withBookingFields && row.stay_buchung_abreise_extra_tag != null
        ? Number(row.stay_buchung_abreise_extra_tag)
        : null,
    buchung_end_datum:
      withBookingFields && row.stay_buchung_end_datum != null
        ? String(row.stay_buchung_end_datum)
        : null,
    stellplatz_lat:
      row.stay_stellplatz_lat != null && Number.isFinite(Number(row.stay_stellplatz_lat))
        ? Number(row.stay_stellplatz_lat)
        : null,
    stellplatz_lng:
      row.stay_stellplatz_lng != null && Number.isFinite(Number(row.stay_stellplatz_lng))
        ? Number(row.stay_stellplatz_lng)
        : null,
    wohnwagen_heading_deg:
      row.stay_wohnwagen_heading_deg != null &&
      Number.isFinite(Number(row.stay_wohnwagen_heading_deg))
        ? Number(row.stay_wohnwagen_heading_deg)
        : null,
    created_at: String(row.stay_created_at || ''),
    campingplatz: mapCampingplatzRow(row),
  }
}

export async function getCampingStaysForVacation(
  db: D1Database,
  vacationId: string
): Promise<VacationCampingStay[]> {
  const byVacation = await getCampingStaysForVacations(db, [vacationId])
  return byVacation.get(vacationId) ?? []
}

/** Batch: Aufenthalte mehrerer Urlaube in einer D1-Abfrage. */
export async function getCampingStaysForVacations(
  db: D1Database,
  vacationIds: string[]
): Promise<Map<string, VacationCampingStay[]>> {
  const grouped = new Map<string, VacationCampingStay[]>()
  for (const id of vacationIds) grouped.set(id, [])
  if (vacationIds.length === 0) return grouped

  const placeholders = vacationIds.map(() => '?').join(',')
  const batchJoin = `
         FROM urlaub_campingplaetze uc
         JOIN campingplaetze c ON uc.campingplatz_id = c.id
         LEFT JOIN campingplatz_fotos cf ON cf.campingplatz_id = c.id AND cf.is_cover = 1
         WHERE uc.urlaub_id IN (${placeholders})
         ORDER BY uc.urlaub_id, (uc.start_datum IS NULL), uc.start_datum, COALESCE(uc.sort_index, 999999), c.name`

  const baseSelect = `SELECT c.*, cf.id AS cover_foto_id, cf.r2_object_key AS cover_r2_object_key,
         cf.google_photo_name AS cover_google_photo_name,
         uc.id AS stay_id, uc.urlaub_id AS stay_urlaub_id, uc.campingplatz_id AS stay_campingplatz_id,
         uc.start_datum AS stay_start, uc.end_datum AS stay_end,
         uc.sort_index AS stay_sort, uc.notizen AS stay_notizen,
         uc.created_at AS stay_created_at`

  const bookingSelect = `,
         uc.platznummer AS stay_platznummer, uc.buchungsnummer AS stay_buchungsnummer,
         uc.buchungsstatus AS stay_buchungsstatus, uc.checkin_zeit AS stay_checkin_zeit,
         uc.checkout_zeit AS stay_checkout_zeit, uc.zugangscode AS stay_zugangscode,
         uc.unterkunftstyp AS stay_unterkunftstyp, uc.preis_gesamt AS stay_preis_gesamt,
         uc.waehrung AS stay_waehrung, uc.anzahlung_betrag AS stay_anzahlung_betrag,
         uc.restzahlung_faellig_am AS stay_restzahlung_faellig_am,
         uc.buchungsdatum AS stay_buchungsdatum, uc.stornierungsfrist AS stay_stornierungsfrist,
         uc.extras_json AS stay_extras_json, uc.kontakt_platz AS stay_kontakt_platz,
         uc.notizen_buchung AS stay_notizen_buchung,
         uc.buchung_abreise_extra_tag AS stay_buchung_abreise_extra_tag,
         uc.buchung_end_datum AS stay_buchung_end_datum`

  const stellplatzSelect = `,
         uc.stellplatz_lat AS stay_stellplatz_lat, uc.stellplatz_lng AS stay_stellplatz_lng,
         uc.wohnwagen_heading_deg AS stay_wohnwagen_heading_deg`

  const selectVariants = [
    baseSelect + bookingSelect + stellplatzSelect,
    baseSelect + bookingSelect,
    baseSelect,
  ]

  for (let i = 0; i < selectVariants.length; i++) {
    const select = selectVariants[i]
    const withBooking = i < 2
    try {
      const result = await db
        .prepare(select + batchJoin)
        .bind(...vacationIds)
        .all<Record<string, unknown>>()
      for (const row of result.results ?? []) {
        const stay = mapVacationCampingStayRow(row, withBooking)
        const list = grouped.get(stay.urlaub_id)
        if (list) list.push(stay)
        else grouped.set(stay.urlaub_id, [stay])
      }
      return grouped
    } catch (error) {
      if (i === selectVariants.length - 1) {
        console.error('Error batch fetching camping stays:', error)
        return grouped
      }
      console.warn(
        'Batch camping stays query fallback (fehlende Spalten?) – nächste Variante wird versucht:',
        error
      )
    }
  }
  return grouped
}

export type StayStellplatzFields = {
  stellplatz_lat?: number | null
  stellplatz_lng?: number | null
  wohnwagen_heading_deg?: number | null
}

/** Stellplatz-Pin / Wohnwagen-Heading für Sonnenausrichtung speichern. */
export async function updateCampingStayStellplatz(
  db: D1Database,
  stayId: string,
  fields: StayStellplatzFields
): Promise<boolean> {
  try {
    const lat =
      fields.stellplatz_lat != null && Number.isFinite(fields.stellplatz_lat)
        ? Number(fields.stellplatz_lat)
        : null
    const lng =
      fields.stellplatz_lng != null && Number.isFinite(fields.stellplatz_lng)
        ? Number(fields.stellplatz_lng)
        : null
    if ((lat == null) !== (lng == null)) return false
    if (lat != null && (lat < -90 || lat > 90 || lng! < -180 || lng! > 180)) return false

    let heading =
      fields.wohnwagen_heading_deg != null && Number.isFinite(fields.wohnwagen_heading_deg)
        ? Number(fields.wohnwagen_heading_deg)
        : null
    if (heading != null) {
      heading = ((heading % 360) + 360) % 360
    }

    await db
      .prepare(
        `UPDATE urlaub_campingplaetze SET
          stellplatz_lat = ?, stellplatz_lng = ?, wohnwagen_heading_deg = ?
         WHERE id = ?`
      )
      .bind(lat, lng, heading, stayId)
      .run()
    return true
  } catch (error) {
    console.error('Error updating stay stellplatz:', error)
    return false
  }
}

function normalizeKatalogLookupText(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/['']/g, '')
    .replace(/\s+/g, ' ')
}

/** Best-effort Wohnwagen-Katalog-Lookup nach Hersteller/Modell[/Baujahr]. */
export async function lookupWohnwagenKatalog(
  db: D1Database,
  hersteller: string,
  modell: string,
  baujahr?: number | null
): Promise<WohnwagenKatalogEntry | null> {
  const h = hersteller.trim()
  const m = modell.trim()
  if (!h || !m) return null
  try {
    let rows: Record<string, unknown>[] = []
    try {
      const result = await db.prepare(`SELECT * FROM wohnwagen_katalog`).all<Record<string, unknown>>()
      rows = result.results ?? []
    } catch {
      const result = await db
        .prepare(
          `SELECT id, hersteller, modell, baujahr_von, baujahr_bis, laenge_m, breite_m, grundriss_json
           FROM wohnwagen_katalog`
        )
        .all<Record<string, unknown>>()
      rows = result.results ?? []
    }
    if (rows.length === 0) return null

    const nh = normalizeKatalogLookupText(h)
    const nm = normalizeKatalogLookupText(m)
    const year =
      baujahr != null && Number.isFinite(baujahr) ? Math.round(Number(baujahr)) : null

    type Scored = { score: number; row: Record<string, unknown> }
    const scored: Scored[] = []
    for (const row of rows) {
      const rh = normalizeKatalogLookupText(String(row.hersteller ?? ''))
      const rm = normalizeKatalogLookupText(String(row.modell ?? ''))
      let score = 0
      if (rh === nh) score += 40
      else if (rh.includes(nh) || nh.includes(rh)) score += 25
      else continue

      if (rm === nm) score += 50
      else if (rm.includes(nm) || nm.includes(rm)) score += 30
      else continue

      if (year != null) {
        const von = row.baujahr_von != null ? Number(row.baujahr_von) : null
        const bis = row.baujahr_bis != null ? Number(row.baujahr_bis) : null
        if (von != null && bis != null && year >= von && year <= bis) score += 20
        else if (von != null && bis == null && year >= von) score += 10
        else if (bis != null && von == null && year <= bis) score += 10
      }
      scored.push({ score, row })
    }
    scored.sort((a, b) => b.score - a.score)
    const best = scored[0]
    if (!best || best.score < 55) return null
    return {
      id: String(best.row.id),
      hersteller: String(best.row.hersteller),
      modell: String(best.row.modell),
      baujahr_von: best.row.baujahr_von != null ? Number(best.row.baujahr_von) : null,
      baujahr_bis: best.row.baujahr_bis != null ? Number(best.row.baujahr_bis) : null,
      laenge_m: Number(best.row.laenge_m),
      breite_m: Number(best.row.breite_m),
      grundriss_json:
        best.row.grundriss_json != null ? String(best.row.grundriss_json) : null,
      source_url: best.row.source_url != null ? String(best.row.source_url) : null,
      grundriss_bild_url:
        best.row.grundriss_bild_url != null ? String(best.row.grundriss_bild_url) : null,
      r2_object_key: best.row.r2_object_key != null ? String(best.row.r2_object_key) : null,
      content_type: best.row.content_type != null ? String(best.row.content_type) : null,
      refreshed_at: best.row.refreshed_at != null ? String(best.row.refreshed_at) : null,
      notes: best.row.notes != null ? String(best.row.notes) : null,
    }
  } catch (error) {
    console.error('Error looking up wohnwagen katalog:', error)
    return null
  }
}

export type RestzahlungAttentionStay = {
  id: string
  urlaub_id: string
  restzahlung_faellig_am: string
  preis_gesamt: number | null
  anzahlung_betrag: number | null
  waehrung: string | null
  campingplatz_name: string
  urlaub_titel: string
}

/** Aufenthalte mit offener Restzahlung für den Heute-Hub. */
export async function getRestzahlungAttentionStays(
  db: D1Database
): Promise<RestzahlungAttentionStay[]> {
  try {
    const res = await db
      .prepare(
        `SELECT uc.id, uc.urlaub_id, uc.restzahlung_faellig_am,
                uc.preis_gesamt, uc.anzahlung_betrag, uc.waehrung,
                c.name AS campingplatz_name, v.titel AS urlaub_titel
         FROM urlaub_campingplaetze uc
         JOIN campingplaetze c ON c.id = uc.campingplatz_id
         JOIN urlaube v ON v.id = uc.urlaub_id
         WHERE uc.restzahlung_faellig_am IS NOT NULL
           AND trim(uc.restzahlung_faellig_am) != ''
           AND (uc.buchungsstatus IS NULL OR uc.buchungsstatus NOT IN ('bezahlt', 'storniert'))
         ORDER BY uc.restzahlung_faellig_am ASC`
      )
      .all<{
        id: string
        urlaub_id: string
        restzahlung_faellig_am: string
        preis_gesamt: number | null
        anzahlung_betrag: number | null
        waehrung: string | null
        campingplatz_name: string
        urlaub_titel: string
      }>()
    return (res.results ?? []).map((row) => ({
      id: row.id,
      urlaub_id: row.urlaub_id,
      restzahlung_faellig_am: String(row.restzahlung_faellig_am),
      preis_gesamt: row.preis_gesamt != null ? Number(row.preis_gesamt) : null,
      anzahlung_betrag: row.anzahlung_betrag != null ? Number(row.anzahlung_betrag) : null,
      waehrung: row.waehrung != null ? String(row.waehrung) : null,
      campingplatz_name: row.campingplatz_name,
      urlaub_titel: row.urlaub_titel,
    }))
  } catch (error) {
    console.error('Error fetching restzahlung attention stays:', error)
    return []
  }
}

/** Alle Campingplätze für mehrere Urlaube in wenigen Datenbank-Runden (eine Query pro Chunk). */
export async function getCampingplaetzeForVacationsBatch(
  db: D1Database,
  vacationIds: string[]
): Promise<Record<string, Campingplatz[]>> {
  const out: Record<string, Campingplatz[]> = {}
  for (const id of vacationIds) {
    out[id] = []
  }
  if (vacationIds.length === 0) return out

  const CHUNK = 400

  try {
    for (let i = 0; i < vacationIds.length; i += CHUNK) {
      const chunk = vacationIds.slice(i, i + CHUNK)
      const placeholders = chunk.map(() => '?').join(',')
      const sql = `SELECT uc.urlaub_id AS urlaub_id, c.*, cf.id AS cover_foto_id, cf.r2_object_key AS cover_r2_object_key,
         cf.google_photo_name AS cover_google_photo_name,
         MIN(uc.start_datum) AS first_start,
         MIN(COALESCE(uc.sort_index, 999999)) AS min_sort
         FROM urlaub_campingplaetze uc
         JOIN campingplaetze c ON uc.campingplatz_id = c.id
         LEFT JOIN campingplatz_fotos cf ON cf.campingplatz_id = c.id AND cf.is_cover = 1
         WHERE uc.urlaub_id IN (${placeholders})
         GROUP BY uc.urlaub_id, c.id
         ORDER BY uc.urlaub_id, (first_start IS NULL), first_start, min_sort, c.land, c.bundesland, c.ort, c.name`
      const result = await db
        .prepare(sql)
        .bind(...chunk)
        .all<Record<string, unknown>>()
      const rows = result.results || []
      for (const row of rows) {
        const uid = String(row.urlaub_id ?? '')
        if (!uid || out[uid] === undefined) continue
        const cpRow = { ...row }
        delete cpRow.urlaub_id
        out[uid].push(mapCampingplatzRow(cpRow))
      }
    }
    return out
  } catch (error) {
    console.error('Error batch-fetching campingplaetze for vacations:', error)
    return out
  }
}

export type CampingStayInput = {
  id?: string | null
  campingplatz_id: string
  start_datum?: string | null
  end_datum?: string | null
  notizen?: string | null
}

/**
 * Setzt die Campingplatz-Aufenthalte eines Urlaubs neu (ersetzt alle bisherigen Zuordnungen).
 * Mehrfachzuordnung desselben Campingplatzes ist möglich. Nach dem Setzen wird der
 * Reisezeitraum des Urlaubs aus den Aufenthaltsdauern abgeleitet (frühester Start /
 * spätestes Ende), sofern mindestens ein Aufenthalt datiert ist.
 */
export async function setCampingplaetzeForVacation(
  db: D1Database,
  vacationId: string,
  stays: CampingStayInput[]
): Promise<boolean> {
  const { setCampingplaetzeForVacationPreservingBooking } = await import('./booking-db')
  return setCampingplaetzeForVacationPreservingBooking(db, vacationId, stays)
}

/**
 * Leitet startdatum/enddatum des Urlaubs aus den datierten Campingplatz-Aufenthalten ab
 * (MIN(start_datum) / MAX(end_datum)) und speichert sie. Gibt es keinen datierten
 * Aufenthalt, bleiben die bestehenden Urlaubsdaten unverändert.
 */
export async function deriveAndPersistVacationDates(
  db: D1Database,
  vacationId: string
): Promise<void> {
  const row = await db
    .prepare(
      `SELECT MIN(start_datum) AS min_start, MAX(end_datum) AS max_end
       FROM urlaub_campingplaetze
       WHERE urlaub_id = ? AND start_datum IS NOT NULL AND start_datum != ''`
    )
    .bind(vacationId)
    .first<{ min_start: string | null; max_end: string | null }>()

  const minStart = row?.min_start || null
  const maxEnd = row?.max_end || minStart || null
  if (!minStart) return

  await db
    .prepare("UPDATE urlaube SET startdatum = ?, enddatum = ?, updated_at = datetime('now') WHERE id = ?")
    .bind(minStart, maxEnd, vacationId)
    .run()

  await recalculateAllOptimierungFaelligkeiten(db)
}

// Routen-Cache
export async function getRouteForUserAndCampingplatz(
  db: D1Database,
  userId: string,
  campingplatzId: string
): Promise<CampingplatzRouteCacheEntry | null> {
  try {
    const row = await db
      .prepare(
        'SELECT * FROM campingplatz_routen_cache WHERE user_id = ? AND campingplatz_id = ?'
      )
      .bind(userId, campingplatzId)
      .first<CampingplatzRouteCacheEntry>()
    return row || null
  } catch (error) {
    console.error('Error fetching route cache entry:', error)
    return null
  }
}

const ROUTE_CACHE_IN_CHUNK = 80

/** Alle Routen-Einträge für einen User und die gegebenen Campingplatz-IDs (D1 IN-Limit beachten). */
export async function getRoutesForUserAndCampingplatzIds(
  db: D1Database,
  userId: string,
  campingplatzIds: string[]
): Promise<Map<string, CampingplatzRouteCacheEntry>> {
  const out = new Map<string, CampingplatzRouteCacheEntry>()
  if (campingplatzIds.length === 0) return out
  try {
    for (let i = 0; i < campingplatzIds.length; i += ROUTE_CACHE_IN_CHUNK) {
      const chunk = campingplatzIds.slice(i, i + ROUTE_CACHE_IN_CHUNK)
      const placeholders = chunk.map(() => '?').join(',')
      const result = await db
        .prepare(
          `SELECT * FROM campingplatz_routen_cache WHERE user_id = ? AND campingplatz_id IN (${placeholders})`
        )
        .bind(userId, ...chunk)
        .all<CampingplatzRouteCacheEntry>()
      for (const row of result.results || []) {
        out.set(row.campingplatz_id, row)
      }
    }
    return out
  } catch (error) {
    console.error('Error bulk-fetching route cache:', error)
    return out
  }
}

export async function setRouteForUserAndCampingplatz(
  db: D1Database,
  entry: CampingplatzRouteCacheEntry
): Promise<boolean> {
  try {
    await db
      .prepare(
        `INSERT INTO campingplatz_routen_cache 
           (user_id, campingplatz_id, distance_km, duration_min, provider, encoded_polyline, return_encoded_polyline, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'))
         ON CONFLICT(user_id, campingplatz_id) DO UPDATE SET
           distance_km = excluded.distance_km,
           duration_min = excluded.duration_min,
           provider = excluded.provider,
           encoded_polyline = excluded.encoded_polyline,
           return_encoded_polyline = excluded.return_encoded_polyline,
           updated_at = datetime('now')`
      )
      .bind(
        entry.user_id,
        entry.campingplatz_id,
        entry.distance_km,
        entry.duration_min,
        entry.provider,
        entry.encoded_polyline ?? null,
        entry.return_encoded_polyline ?? null
      )
      .run()
    return true
  } catch (error) {
    console.error('Error setting route cache entry:', error)
    return false
  }
}

export async function deleteRoutesForUser(
  db: D1Database,
  userId: string
): Promise<boolean> {
  try {
    await db
      .prepare('DELETE FROM campingplatz_routen_cache WHERE user_id = ?')
      .bind(userId)
      .run()
    return true
  } catch (error) {
    console.error('Error deleting route cache entries for user:', error)
    return false
  }
}

export async function deleteRoutesForCampingplatz(
  db: D1Database,
  campingplatzId: string
): Promise<boolean> {
  try {
    await db
      .prepare('DELETE FROM campingplatz_routen_cache WHERE campingplatz_id = ?')
      .bind(campingplatzId)
      .run()
    return true
  } catch (error) {
    console.error('Error deleting route cache entries for campingplatz:', error)
    return false
  }
}

// Segment-Routen-Cache (Campingplatz -> Campingplatz)
export async function getSegmentRoute(
  db: D1Database,
  fromCampingplatzId: string,
  toCampingplatzId: string
): Promise<CampingplatzSegmentRouteCacheEntry | null> {
  try {
    const row = await db
      .prepare(
        'SELECT * FROM campingplatz_segment_routen_cache WHERE from_campingplatz_id = ? AND to_campingplatz_id = ?'
      )
      .bind(fromCampingplatzId, toCampingplatzId)
      .first<CampingplatzSegmentRouteCacheEntry>()
    return row || null
  } catch (error) {
    console.error('Error fetching segment route cache entry:', error)
    return null
  }
}

export async function setSegmentRoute(
  db: D1Database,
  entry: CampingplatzSegmentRouteCacheEntry
): Promise<boolean> {
  try {
    await db
      .prepare(
        `INSERT INTO campingplatz_segment_routen_cache
           (from_campingplatz_id, to_campingplatz_id, distance_km, duration_min, provider, encoded_polyline, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, datetime('now'))
         ON CONFLICT(from_campingplatz_id, to_campingplatz_id) DO UPDATE SET
           distance_km = excluded.distance_km,
           duration_min = excluded.duration_min,
           provider = excluded.provider,
           encoded_polyline = excluded.encoded_polyline,
           updated_at = datetime('now')`
      )
      .bind(
        entry.from_campingplatz_id,
        entry.to_campingplatz_id,
        entry.distance_km,
        entry.duration_min,
        entry.provider,
        entry.encoded_polyline ?? null
      )
      .run()
    return true
  } catch (error) {
    console.error('Error setting segment route cache entry:', error)
    return false
  }
}

/** Alle User (für Admin: Passwort zurücksetzen, etc.) */
export async function getUsers(
  db: D1Database
): Promise<Array<{ id: string; email: string; role: UserRole; mitreisender_id: string | null; mitreisender_name?: string | null }>> {
  try {
    const result = await db
      .prepare(
        'SELECT u.id, u.email, u.role, u.mitreisender_id, m.name as mitreisender_name FROM users u LEFT JOIN mitreisende m ON u.mitreisender_id = m.id ORDER BY u.email'
      )
      .all<{ id: string; email: string; role: string; mitreisender_id: string | null; mitreisender_name: string | null }>()
    return (result.results || []).map((r) => ({
      id: r.id,
      email: r.email,
      role: r.role as UserRole,
      mitreisender_id: r.mitreisender_id,
      mitreisender_name: r.mitreisender_name ?? null
    }))
  } catch (error) {
    console.error('Error fetching users:', error)
    return []
  }
}

export async function createUser(
  db: D1Database,
  email: string,
  passwordHash: string,
  role: UserRole,
  mitreisenderId: string | null
): Promise<string | null> {
  try {
    const id = crypto.randomUUID()
    await db
      .prepare(
        'INSERT INTO users (id, email, password_hash, role, mitreisender_id) VALUES (?, ?, ?, ?, ?)'
      )
      .bind(id, email.toLowerCase().trim(), passwordHash, role, mitreisenderId)
      .run()
    return id
  } catch (error) {
    console.error('Error creating user:', error)
    return null
  }
}

export async function updateUserRole(
  db: D1Database,
  userId: string,
  role: UserRole
): Promise<boolean> {
  try {
    await db
      .prepare('UPDATE users SET role = ?, updated_at = datetime(\'now\') WHERE id = ?')
      .bind(role, userId)
      .run()
    return true
  } catch (error) {
    console.error('Error updating user role:', error)
    return false
  }
}

export async function updateUserMitreisender(
  db: D1Database,
  userId: string,
  mitreisenderId: string | null
): Promise<boolean> {
  try {
    await db
      .prepare('UPDATE users SET mitreisender_id = ?, updated_at = datetime(\'now\') WHERE id = ?')
      .bind(mitreisenderId, userId)
      .run()
    return true
  } catch (error) {
    console.error('Error updating user mitreisender:', error)
    return false
  }
}

export async function updateUserPassword(
  db: D1Database,
  userId: string,
  passwordHash: string,
  setMustChangePassword?: boolean
): Promise<boolean> {
  try {
    if (setMustChangePassword === true) {
      await db
        .prepare(
          'UPDATE users SET password_hash = ?, password_reset_token = NULL, password_reset_expires = NULL, must_change_password = 1, updated_at = datetime(\'now\') WHERE id = ?'
        )
        .bind(passwordHash, userId)
        .run()
    } else {
      await db
        .prepare(
          'UPDATE users SET password_hash = ?, password_reset_token = NULL, password_reset_expires = NULL, updated_at = datetime(\'now\') WHERE id = ?'
        )
        .bind(passwordHash, userId)
        .run()
    }
    return true
  } catch (error) {
    console.error('Error updating user password:', error)
    return false
  }
}

/** must_change_password zurücksetzen (nach eigener Passwortänderung) */
export async function clearUserMustChangePassword(
  db: D1Database,
  userId: string
): Promise<boolean> {
  try {
    await db
      .prepare('UPDATE users SET must_change_password = 0, updated_at = datetime(\'now\') WHERE id = ?')
      .bind(userId)
      .run()
    return true
  } catch (error) {
    console.error('Error clearing must_change_password:', error)
    return false
  }
}

export async function updateMitreisenderUserId(
  db: D1Database,
  mitreisenderId: string,
  userId: string | null
): Promise<boolean> {
  try {
    await db
      .prepare('UPDATE mitreisende SET user_id = ?, updated_at = datetime(\'now\') WHERE id = ?')
      .bind(userId, mitreisenderId)
      .run()
    return true
  } catch (error) {
    console.error('Error updating mitreisender user_id:', error)
    return false
  }
}

// --- Auth: Einladungen ---

export async function getInvitationByToken(
  db: D1Database,
  token: string
): Promise<(Einladung & { mitreisender_name: string }) | null> {
  const row = await db
    .prepare(
      `SELECT e.*, m.name as mitreisender_name 
       FROM einladungen e 
       JOIN mitreisende m ON e.mitreisender_id = m.id 
       WHERE e.token = ? AND e.angenommen_am IS NULL`
    )
    .bind(token)
    .first<Einladung & { mitreisender_name: string }>()
  return row
}

export async function createInvitation(
  db: D1Database,
  mitreisenderId: string,
  role: 'admin' | 'standard',
  createdByUserId: string
): Promise<{ id: string; token: string } | null> {
  try {
    const id = crypto.randomUUID()
    const token = crypto.randomUUID() + crypto.randomUUID().replace(/-/g, '')
    await db
      .prepare(
        'INSERT INTO einladungen (id, token, mitreisender_id, role, erstellt_von) VALUES (?, ?, ?, ?, ?)'
      )
      .bind(id, token, mitreisenderId, role, createdByUserId)
      .run()
    return { id, token }
  } catch (error) {
    console.error('Error creating invitation:', error)
    return null
  }
}

export async function acceptInvitation(
  db: D1Database,
  invitationId: string
): Promise<boolean> {
  try {
    await db
      .prepare(
        'UPDATE einladungen SET angenommen_am = datetime(\'now\') WHERE id = ?'
      )
      .bind(invitationId)
      .run()
    return true
  } catch (error) {
    console.error('Error accepting invitation:', error)
    return false
  }
}

// --- Auth: Mitreisende Berechtigungen ---

export async function getMitreisendeBerechtigungen(
  db: D1Database,
  mitreisenderId: string
): Promise<string[]> {
  const rows = await db
    .prepare('SELECT berechtigung FROM mitreisende_berechtigungen WHERE mitreisender_id = ?')
    .bind(mitreisenderId)
    .all<{ berechtigung: string }>()
  return (rows.results || []).map(r => r.berechtigung)
}

export async function setMitreisendeBerechtigungen(
  db: D1Database,
  mitreisenderId: string,
  berechtigungen: string[]
): Promise<boolean> {
  try {
    await db
      .prepare('DELETE FROM mitreisende_berechtigungen WHERE mitreisender_id = ?')
      .bind(mitreisenderId)
      .run()
    for (const b of berechtigungen) {
      await db
        .prepare(
          'INSERT INTO mitreisende_berechtigungen (mitreisender_id, berechtigung) VALUES (?, ?)'
        )
        .bind(mitreisenderId, b)
        .run()
    }
    return true
  } catch (error) {
    console.error('Error setting mitreisende berechtigungen:', error)
    return false
  }
}

// --- Checklisten (Tools) ---

function rowErledigtToBool(v: number | boolean | undefined): boolean {
  return v === true || v === 1
}

/** D1-Zeile: SQLite liefert erledigt als 0/1 */
type ChecklisteEintragRow = Omit<ChecklisteEintrag, 'erledigt'> & { erledigt: number }

function mapEintragRow(e: ChecklisteEintragRow): ChecklisteEintrag {
  return {
    ...e,
    erledigt: rowErledigtToBool(e.erledigt),
  }
}

function mapChecklisteRow(row: Checkliste): Checkliste {
  return {
    ...row,
    hub_anlass: normalizeHubAnlass(row.hub_anlass),
  }
}

export async function getChecklistenFullTree(db: D1Database): Promise<ChecklisteMitStruktur[]> {
  try {
    const lists = await db
      .prepare('SELECT * FROM checklisten ORDER BY reihenfolge ASC, titel ASC')
      .all<Checkliste>()
    const rows = lists.results || []
    if (rows.length === 0) return []

    const ids = rows.map(r => r.id)
    const ph = ids.map(() => '?').join(',')

    const catsRes = await db
      .prepare(
        `SELECT * FROM checklisten_kategorien WHERE checklist_id IN (${ph}) ORDER BY checklist_id, reihenfolge ASC, titel ASC`
      )
      .bind(...ids)
      .all<ChecklisteKategorie>()
    const allCats = catsRes.results || []

    const entsRes = await db
      .prepare(
        `SELECT * FROM checklisten_eintraege WHERE checklist_id IN (${ph}) ORDER BY checklist_id, kategorie_id, reihenfolge ASC`
      )
      .bind(...ids)
      .all<ChecklisteEintragRow>()
    const allEnts = (entsRes.results || []).map(e => mapEintragRow(e as ChecklisteEintragRow))

    const entsByKat = new Map<string, ChecklisteEintrag[]>()
    for (const e of allEnts) {
      const list = entsByKat.get(e.kategorie_id) ?? []
      list.push(e)
      entsByKat.set(e.kategorie_id, list)
    }

    const catsByList = new Map<string, ChecklisteKategorie[]>()
    for (const k of allCats) {
      const list = catsByList.get(k.checklist_id) ?? []
      list.push(k)
      catsByList.set(k.checklist_id, list)
    }

    return rows.map(c => {
      const list = mapChecklisteRow(c)
      return {
        ...list,
        kategorien: (catsByList.get(list.id) ?? []).map(kat => ({
          ...kat,
          eintraege: entsByKat.get(kat.id) ?? [],
        })),
      }
    })
  } catch (error) {
    console.error('Error getChecklistenFullTree:', error)
    return []
  }
}

/** Checklisten-Fortschritt für den Home-Hub – ohne Kategorien/Eintragstexte. */
export async function getChecklistenHubSummaries(
  db: D1Database
): Promise<{ id: string; titel: string; hub_anlass: ChecklisteHubAnlass; done: number; total: number }[]> {
  try {
    const [listsRes, countsRes] = await Promise.all([
      db
        .prepare('SELECT id, titel, hub_anlass FROM checklisten')
        .all<{ id: string; titel: string; hub_anlass: string | null }>(),
      db
        .prepare(
          `SELECT checklist_id,
                  COUNT(*) AS total,
                  SUM(CASE WHEN erledigt = 1 THEN 1 ELSE 0 END) AS done
           FROM checklisten_eintraege
           GROUP BY checklist_id`
        )
        .all<{ checklist_id: string; total: number; done: number }>(),
    ])
    const counts = new Map<string, { total: number; done: number }>()
    for (const row of countsRes.results || []) {
      counts.set(String(row.checklist_id), {
        total: Number(row.total ?? 0),
        done: Number(row.done ?? 0),
      })
    }
    return (listsRes.results || []).map((row) => {
      const c = counts.get(String(row.id))
      return {
        id: String(row.id),
        titel: String(row.titel),
        hub_anlass: normalizeHubAnlass(row.hub_anlass),
        done: c?.done ?? 0,
        total: c?.total ?? 0,
      }
    })
  } catch (error) {
    console.error('Error getChecklistenHubSummaries:', error)
    return []
  }
}

export async function getChecklisteById(
  db: D1Database,
  checklistId: string
): Promise<ChecklisteMitStruktur | null> {
  try {
    const c = await db
      .prepare('SELECT * FROM checklisten WHERE id = ?')
      .bind(checklistId)
      .first<Checkliste>()
    if (!c) return null
    const mapped = mapChecklisteRow(c)

    const catsRes = await db
      .prepare(
        'SELECT * FROM checklisten_kategorien WHERE checklist_id = ? ORDER BY reihenfolge ASC, titel ASC'
      )
      .bind(checklistId)
      .all<ChecklisteKategorie>()
    const cats = catsRes.results || []

    const entsRes = await db
      .prepare(
        'SELECT * FROM checklisten_eintraege WHERE checklist_id = ? ORDER BY kategorie_id, reihenfolge ASC'
      )
      .bind(checklistId)
      .all<ChecklisteEintragRow>()
    const allEnts = (entsRes.results || []).map(e => mapEintragRow(e as ChecklisteEintragRow))

    const entsByKat = new Map<string, ChecklisteEintrag[]>()
    for (const e of allEnts) {
      const list = entsByKat.get(e.kategorie_id) ?? []
      list.push(e)
      entsByKat.set(e.kategorie_id, list)
    }

    return {
      ...mapped,
      kategorien: cats.map(kat => ({
        ...kat,
        eintraege: entsByKat.get(kat.id) ?? [],
      })),
    }
  } catch (error) {
    console.error('Error getChecklisteById:', error)
    return null
  }
}

export async function createCheckliste(
  db: D1Database,
  titel: string,
  hubAnlass: ChecklisteHubAnlass = 'keine'
): Promise<string | null> {
  try {
    const id = crypto.randomUUID()
    const maxRow = await db
      .prepare('SELECT MAX(reihenfolge) as m FROM checklisten')
      .first<{ m: number | null }>()
    const reihenfolge = (maxRow?.m ?? -1) + 1
    await db
      .prepare(
        'INSERT INTO checklisten (id, titel, reihenfolge, hub_anlass) VALUES (?, ?, ?, ?)'
      )
      .bind(id, titel.trim(), reihenfolge, normalizeHubAnlass(hubAnlass))
      .run()
    return id
  } catch (error) {
    console.error('Error createCheckliste:', error)
    return null
  }
}

export async function updateCheckliste(
  db: D1Database,
  id: string,
  fields: { titel?: string; reihenfolge?: number; hub_anlass?: ChecklisteHubAnlass }
): Promise<boolean> {
  try {
    if (fields.titel !== undefined) {
      await db
        .prepare('UPDATE checklisten SET titel = ? WHERE id = ?')
        .bind(fields.titel.trim(), id)
        .run()
    }
    if (fields.reihenfolge !== undefined) {
      await db
        .prepare('UPDATE checklisten SET reihenfolge = ? WHERE id = ?')
        .bind(fields.reihenfolge, id)
        .run()
    }
    if (fields.hub_anlass !== undefined) {
      await db
        .prepare('UPDATE checklisten SET hub_anlass = ? WHERE id = ?')
        .bind(normalizeHubAnlass(fields.hub_anlass), id)
        .run()
    }
    return true
  } catch (error) {
    console.error('Error updateCheckliste:', error)
    return false
  }
}

export async function deleteCheckliste(db: D1Database, id: string): Promise<boolean> {
  try {
    await db.prepare('DELETE FROM checklisten WHERE id = ?').bind(id).run()
    return true
  } catch (error) {
    console.error('Error deleteCheckliste:', error)
    return false
  }
}

export async function reorderChecklisten(db: D1Database, orderedIds: string[]): Promise<boolean> {
  try {
    for (let i = 0; i < orderedIds.length; i++) {
      await db
        .prepare('UPDATE checklisten SET reihenfolge = ? WHERE id = ?')
        .bind(i, orderedIds[i])
        .run()
    }
    return true
  } catch (error) {
    console.error('Error reorderChecklisten:', error)
    return false
  }
}

export async function createChecklisteKategorie(
  db: D1Database,
  checklistId: string,
  titel: string
): Promise<string | null> {
  try {
    const id = crypto.randomUUID()
    const maxRow = await db
      .prepare(
        'SELECT MAX(reihenfolge) as m FROM checklisten_kategorien WHERE checklist_id = ?'
      )
      .bind(checklistId)
      .first<{ m: number | null }>()
    const reihenfolge = (maxRow?.m ?? -1) + 1
    await db
      .prepare(
        'INSERT INTO checklisten_kategorien (id, checklist_id, titel, reihenfolge) VALUES (?, ?, ?, ?)'
      )
      .bind(id, checklistId, titel.trim(), reihenfolge)
      .run()
    return id
  } catch (error) {
    console.error('Error createChecklisteKategorie:', error)
    return null
  }
}

export async function updateChecklisteKategorie(
  db: D1Database,
  checklistId: string,
  id: string,
  fields: { titel?: string; reihenfolge?: number }
): Promise<boolean> {
  try {
    const exists = await db
      .prepare(
        'SELECT 1 as x FROM checklisten_kategorien WHERE id = ? AND checklist_id = ? LIMIT 1'
      )
      .bind(id, checklistId)
      .first<{ x: number }>()
    if (!exists) return false
    if (fields.titel !== undefined) {
      await db
        .prepare(
          'UPDATE checklisten_kategorien SET titel = ? WHERE id = ? AND checklist_id = ?'
        )
        .bind(fields.titel.trim(), id, checklistId)
        .run()
    }
    if (fields.reihenfolge !== undefined) {
      await db
        .prepare(
          'UPDATE checklisten_kategorien SET reihenfolge = ? WHERE id = ? AND checklist_id = ?'
        )
        .bind(fields.reihenfolge, id, checklistId)
        .run()
    }
    return true
  } catch (error) {
    console.error('Error updateChecklisteKategorie:', error)
    return false
  }
}

export async function deleteChecklisteKategorie(
  db: D1Database,
  checklistId: string,
  id: string
): Promise<boolean> {
  try {
    const r = await db
      .prepare('DELETE FROM checklisten_kategorien WHERE id = ? AND checklist_id = ?')
      .bind(id, checklistId)
      .run()
    return r.success && (r.meta?.changes ?? 0) > 0
  } catch (error) {
    console.error('Error deleteChecklisteKategorie:', error)
    return false
  }
}

export async function reorderChecklisteKategorien(
  db: D1Database,
  checklistId: string,
  orderedIds: string[]
): Promise<boolean> {
  try {
    for (let i = 0; i < orderedIds.length; i++) {
      await db
        .prepare(
          'UPDATE checklisten_kategorien SET reihenfolge = ? WHERE id = ? AND checklist_id = ?'
        )
        .bind(i, orderedIds[i], checklistId)
        .run()
    }
    return true
  } catch (error) {
    console.error('Error reorderChecklisteKategorien:', error)
    return false
  }
}

export async function createChecklisteEintrag(
  db: D1Database,
  checklistId: string,
  kategorieId: string,
  text: string
): Promise<string | null> {
  try {
    const cat = await db
      .prepare('SELECT checklist_id FROM checklisten_kategorien WHERE id = ?')
      .bind(kategorieId)
      .first<{ checklist_id: string }>()
    if (!cat || cat.checklist_id !== checklistId) return null
    const id = crypto.randomUUID()
    const maxRow = await db
      .prepare(
        'SELECT MAX(reihenfolge) as m FROM checklisten_eintraege WHERE kategorie_id = ?'
      )
      .bind(kategorieId)
      .first<{ m: number | null }>()
    const reihenfolge = (maxRow?.m ?? -1) + 1
    await db
      .prepare(
        `INSERT INTO checklisten_eintraege (id, checklist_id, kategorie_id, text, reihenfolge, erledigt)
         VALUES (?, ?, ?, ?, ?, 0)`
      )
      .bind(id, checklistId, kategorieId, text.trim(), reihenfolge)
      .run()
    return id
  } catch (error) {
    console.error('Error createChecklisteEintrag:', error)
    return null
  }
}

export async function updateChecklisteEintrag(
  db: D1Database,
  checklistId: string,
  id: string,
  fields: { text?: string; kategorie_id?: string; reihenfolge?: number }
): Promise<boolean> {
  try {
    const row = await db
      .prepare('SELECT checklist_id, kategorie_id FROM checklisten_eintraege WHERE id = ?')
      .bind(id)
      .first<{ checklist_id: string; kategorie_id: string }>()
    if (!row || row.checklist_id !== checklistId) return false
    if (fields.text !== undefined) {
      await db
        .prepare('UPDATE checklisten_eintraege SET text = ? WHERE id = ? AND checklist_id = ?')
        .bind(fields.text.trim(), id, checklistId)
        .run()
    }
    if (fields.kategorie_id !== undefined) {
      const cat = await db
        .prepare('SELECT checklist_id FROM checklisten_kategorien WHERE id = ?')
        .bind(fields.kategorie_id)
        .first<{ checklist_id: string }>()
      if (!cat || cat.checklist_id !== checklistId) return false
      await db
        .prepare(
          'UPDATE checklisten_eintraege SET kategorie_id = ? WHERE id = ? AND checklist_id = ?'
        )
        .bind(fields.kategorie_id, id, checklistId)
        .run()
    }
    if (fields.reihenfolge !== undefined) {
      await db
        .prepare(
          'UPDATE checklisten_eintraege SET reihenfolge = ? WHERE id = ? AND checklist_id = ?'
        )
        .bind(fields.reihenfolge, id, checklistId)
        .run()
    }
    return true
  } catch (error) {
    console.error('Error updateChecklisteEintrag:', error)
    return false
  }
}

export async function deleteChecklisteEintrag(
  db: D1Database,
  checklistId: string,
  id: string
): Promise<boolean> {
  try {
    const r = await db
      .prepare('DELETE FROM checklisten_eintraege WHERE id = ? AND checklist_id = ?')
      .bind(id, checklistId)
      .run()
    return r.success
  } catch (error) {
    console.error('Error deleteChecklisteEintrag:', error)
    return false
  }
}

export async function reorderChecklisteEintraege(
  db: D1Database,
  checklistId: string,
  updates: { id: string; kategorie_id: string; reihenfolge: number }[]
): Promise<boolean> {
  try {
    for (const u of updates) {
      const row = await db
        .prepare('SELECT checklist_id FROM checklisten_eintraege WHERE id = ?')
        .bind(u.id)
        .first<{ checklist_id: string }>()
      if (!row || row.checklist_id !== checklistId) return false
      const cat = await db
        .prepare('SELECT checklist_id FROM checklisten_kategorien WHERE id = ?')
        .bind(u.kategorie_id)
        .first<{ checklist_id: string }>()
      if (!cat || cat.checklist_id !== checklistId) return false
    }
    for (const u of updates) {
      await db
        .prepare(
          `UPDATE checklisten_eintraege SET kategorie_id = ?, reihenfolge = ?
           WHERE id = ? AND checklist_id = ?`
        )
        .bind(u.kategorie_id, u.reihenfolge, u.id, checklistId)
        .run()
    }
    return true
  } catch (error) {
    console.error('Error reorderChecklisteEintraege:', error)
    return false
  }
}

export async function setChecklisteEintragErledigt(
  db: D1Database,
  checklistId: string,
  eintragId: string,
  erledigt: boolean
): Promise<boolean> {
  try {
    const r = await db
      .prepare(
        `UPDATE checklisten_eintraege SET erledigt = ? WHERE id = ? AND checklist_id = ?`
      )
      .bind(erledigt ? 1 : 0, eintragId, checklistId)
      .run()
    return r.success && (r.meta?.changes ?? 0) > 0
  } catch (error) {
    console.error('Error setChecklisteEintragErledigt:', error)
    return false
  }
}

export async function resetChecklisteErledigt(db: D1Database, checklistId: string): Promise<boolean> {
  try {
    await db
      .prepare(
        'UPDATE checklisten_eintraege SET erledigt = 0 WHERE checklist_id = ?'
      )
      .bind(checklistId)
      .run()
    return true
  } catch (error) {
    console.error('Error resetChecklisteErledigt:', error)
    return false
  }
}

// --- Optimierungen (Tools, Admin) ---

const OPTIMIERUNG_STATUS_ORDER: Record<OptimierungStatus, number> = {
  in_arbeit: 0,
  geplant: 1,
  idee: 2,
  erledigt: 3,
  verworfen: 4,
}

const OPTIMIERUNG_PRIO_ORDER: Record<string, number> = {
  hoch: 0,
  mittel: 1,
  niedrig: 2,
}

function mapOptimierungRow(row: Record<string, unknown>): Optimierung {
  const modusRaw = row.faelligkeit_modus != null ? String(row.faelligkeit_modus) : null
  const modus =
    modusRaw === 'naechster_urlaub' ||
    modusRaw === 'saisonstart' ||
    modusRaw === 'irgendwann'
      ? modusRaw
      : null
  return {
    id: String(row.id),
    titel: String(row.titel),
    notiz: row.notiz != null ? String(row.notiz) : null,
    bereich: (row.bereich as OptimierungBereich) || 'ausstattung',
    status: (row.status as OptimierungStatus) || 'idee',
    prioritaet: row.prioritaet != null ? (String(row.prioritaet) as OptimierungPrioritaet) : null,
    zeitfenster:
      row.zeitfenster != null ? (String(row.zeitfenster) as OptimierungZeitfenster) : null,
    zeit_jahr: row.zeit_jahr != null ? Number(row.zeit_jahr) : null,
    zeit_notiz: row.zeit_notiz != null ? String(row.zeit_notiz) : null,
    faelligkeit_modus: modus,
    faellig_am: row.faellig_am != null ? String(row.faellig_am) : null,
    faelligkeit_bezug_am:
      row.faelligkeit_bezug_am != null ? String(row.faelligkeit_bezug_am) : null,
    reihenfolge: Number(row.reihenfolge ?? 0),
    created_at: String(row.created_at),
    updated_at: row.updated_at != null ? String(row.updated_at) : undefined,
  }
}

function mapOptimierungLinkRow(row: Record<string, unknown>): OptimierungLink {
  return {
    id: String(row.id),
    optimierung_id: String(row.optimierung_id),
    url: String(row.url),
    reihenfolge: Number(row.reihenfolge ?? 0),
    created_at: String(row.created_at),
  }
}

function mapOptimierungFotoRow(row: Record<string, unknown>): OptimierungFoto {
  return {
    id: String(row.id),
    optimierung_id: String(row.optimierung_id),
    sort_index: Number(row.sort_index ?? 0),
    r2_object_key: row.r2_object_key != null ? String(row.r2_object_key) : null,
    content_type: row.content_type != null ? String(row.content_type) : null,
    created_at: String(row.created_at),
  }
}

function sortOptimierungen(items: Optimierung[]): Optimierung[] {
  return [...items].sort((a, b) => {
    const statusDiff =
      (OPTIMIERUNG_STATUS_ORDER[a.status] ?? 99) - (OPTIMIERUNG_STATUS_ORDER[b.status] ?? 99)
    if (statusDiff !== 0) return statusDiff
    const prioA = a.prioritaet ? (OPTIMIERUNG_PRIO_ORDER[a.prioritaet] ?? 3) : 3
    const prioB = b.prioritaet ? (OPTIMIERUNG_PRIO_ORDER[b.prioritaet] ?? 3) : 3
    if (prioA !== prioB) return prioA - prioB
    if (a.reihenfolge !== b.reihenfolge) return a.reihenfolge - b.reihenfolge
    return a.created_at.localeCompare(b.created_at)
  })
}

async function attachOptimierungRelations(
  db: D1Database,
  items: Optimierung[]
): Promise<Optimierung[]> {
  if (items.length === 0) return items
  const ids = items.map((i) => i.id)
  const ph = ids.map(() => '?').join(',')

  const [linksRes, fotosRes] = await Promise.all([
    db
      .prepare(
        `SELECT id, optimierung_id, url, reihenfolge, created_at
         FROM optimierungen_links WHERE optimierung_id IN (${ph})
         ORDER BY optimierung_id, reihenfolge ASC, created_at ASC`
      )
      .bind(...ids)
      .all(),
    db
      .prepare(
        `SELECT optimierung_id,
                COUNT(*) AS foto_count,
                (SELECT f2.id FROM optimierungen_fotos f2
                 WHERE f2.optimierung_id = f.optimierung_id
                 ORDER BY f2.sort_index ASC, f2.created_at ASC
                 LIMIT 1) AS cover_id
         FROM optimierungen_fotos f
         WHERE f.optimierung_id IN (${ph})
         GROUP BY f.optimierung_id`
      )
      .bind(...ids)
      .all(),
  ])

  const linksByOpt = new Map<string, OptimierungLink[]>()
  for (const row of (linksRes.results || []) as Record<string, unknown>[]) {
    const link = mapOptimierungLinkRow(row)
    const list = linksByOpt.get(link.optimierung_id) ?? []
    list.push(link)
    linksByOpt.set(link.optimierung_id, list)
  }

  const fotoMetaByOpt = new Map<string, { count: number; coverId: string | null }>()
  for (const row of (fotosRes.results || []) as Record<string, unknown>[]) {
    const optId = String(row.optimierung_id)
    fotoMetaByOpt.set(optId, {
      count: Number(row.foto_count ?? 0),
      coverId: row.cover_id != null ? String(row.cover_id) : null,
    })
  }

  return items.map((item) => {
    const meta = fotoMetaByOpt.get(item.id)
    return {
      ...item,
      links: linksByOpt.get(item.id) ?? [],
      foto_count: meta?.count ?? 0,
      cover_foto_id: meta?.coverId ?? null,
    }
  })
}

export async function getOptimierungen(
  db: D1Database,
  statusFilter?: OptimierungStatus,
  options?: { relations?: boolean }
): Promise<Optimierung[]> {
  try {
    const slim = options?.relations === false
    let sql: string
    const binds: string[] = []
    if (slim) {
      sql = `SELECT id, titel, status, zeitfenster, faelligkeit_modus, faellig_am, reihenfolge, created_at
             FROM optimierungen
             WHERE status IN ('geplant', 'in_arbeit')`
      if (statusFilter) {
        sql += ' AND status = ?'
        binds.push(statusFilter)
      }
    } else if (statusFilter) {
      sql = 'SELECT * FROM optimierungen WHERE status = ?'
      binds.push(statusFilter)
    } else {
      sql = 'SELECT * FROM optimierungen'
    }
    const res =
      binds.length > 0 ? await db.prepare(sql).bind(...binds).all() : await db.prepare(sql).all()
    const rows = (res.results || []) as Record<string, unknown>[]
    const sorted = sortOptimierungen(rows.map(mapOptimierungRow))
    if (slim) return sorted
    return attachOptimierungRelations(db, sorted)
  } catch (error) {
    console.error('Error getOptimierungen:', error)
    return []
  }
}

export async function getOptimierungById(
  db: D1Database,
  id: string
): Promise<Optimierung | null> {
  try {
    const row = await db
      .prepare('SELECT * FROM optimierungen WHERE id = ?')
      .bind(id)
      .first()
    if (!row) return null
    const [withRel] = await attachOptimierungRelations(db, [
      mapOptimierungRow(row as Record<string, unknown>),
    ])
    return withRel ?? null
  } catch (error) {
    console.error('Error getOptimierungById:', error)
    return null
  }
}

export async function replaceOptimierungLinks(
  db: D1Database,
  optimierungId: string,
  urls: string[]
): Promise<boolean> {
  try {
    await db
      .prepare('DELETE FROM optimierungen_links WHERE optimierung_id = ?')
      .bind(optimierungId)
      .run()
    const cleaned = urls.map((u) => u.trim()).filter((u) => u.length > 0)
    for (let i = 0; i < cleaned.length; i++) {
      await db
        .prepare(
          `INSERT INTO optimierungen_links (id, optimierung_id, url, reihenfolge)
           VALUES (?, ?, ?, ?)`
        )
        .bind(crypto.randomUUID(), optimierungId, cleaned[i], i)
        .run()
    }
    return true
  } catch (error) {
    console.error('Error replaceOptimierungLinks:', error)
    return false
  }
}

export type CreateOptimierungInput = {
  /** Optional: Client-ID für Offline-Anlegen (sonst Server-UUID) */
  id?: string
  titel: string
  notiz?: string | null
  bereich?: OptimierungBereich
  status?: OptimierungStatus
  prioritaet?: OptimierungPrioritaet | null
  faelligkeit_modus?: 'naechster_urlaub' | 'saisonstart' | 'irgendwann' | null
  links?: string[]
}

export async function createOptimierung(
  db: D1Database,
  input: CreateOptimierungInput
): Promise<string | null> {
  try {
    const { computeFaelligAm } = await import('@/lib/optimierung-faelligkeit')
    const id = input.id?.trim() || crypto.randomUUID()
    const maxRow = await db
      .prepare('SELECT MAX(reihenfolge) as m FROM optimierungen')
      .first<{ m: number | null }>()
    const reihenfolge = (maxRow?.m ?? -1) + 1
    const titel = input.titel.trim()
    if (!titel) return null

    const { todayInAppTimezone } = await import('@/lib/app-timezone')
    const status = input.status ?? 'idee'
    const clearFaelligkeit = status === 'idee' || status === 'verworfen'
    const modus = clearFaelligkeit ? null : (input.faelligkeit_modus ?? null)
    const vacations = clearFaelligkeit || !modus ? [] : await getVacations(db)
    const bezugAm =
      !clearFaelligkeit && modus === 'saisonstart' ? todayInAppTimezone() : null
    const faelligAm =
      clearFaelligkeit || !modus
        ? null
        : computeFaelligAm(modus, vacations, { bezugYmd: bezugAm })

    await db
      .prepare(
        `INSERT INTO optimierungen (
          id, titel, notiz, bereich, status, prioritaet,
          faelligkeit_modus, faellig_am, faelligkeit_bezug_am, reihenfolge
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        id,
        titel,
        input.notiz?.trim() || null,
        input.bereich ?? 'ausstattung',
        status,
        input.prioritaet ?? 'mittel',
        modus,
        faelligAm,
        bezugAm,
        reihenfolge
      )
      .run()
    if (input.links) {
      await replaceOptimierungLinks(db, id, input.links)
    }
    return id
  } catch (error) {
    console.error('Error createOptimierung:', error)
    return null
  }
}

export type UpdateOptimierungInput = {
  titel?: string
  notiz?: string | null
  bereich?: OptimierungBereich
  status?: OptimierungStatus
  prioritaet?: OptimierungPrioritaet | null
  faelligkeit_modus?: 'naechster_urlaub' | 'saisonstart' | 'irgendwann' | null
  reihenfolge?: number
  links?: string[]
}

export async function updateOptimierung(
  db: D1Database,
  id: string,
  fields: UpdateOptimierungInput
): Promise<boolean> {
  try {
    const { computeFaelligAm } = await import('@/lib/optimierung-faelligkeit')
    const existing = await getOptimierungById(db, id)
    if (!existing) return false

    const titel =
      fields.titel !== undefined ? fields.titel.trim() : existing.titel
    if (!titel) return false

    const notiz =
      fields.notiz !== undefined
        ? fields.notiz?.trim() || null
        : existing.notiz
    const bereich = fields.bereich ?? existing.bereich
    const status = fields.status ?? existing.status
    const prioritaet =
      fields.prioritaet !== undefined ? fields.prioritaet : existing.prioritaet
    const reihenfolge =
      fields.reihenfolge !== undefined ? fields.reihenfolge : existing.reihenfolge

    const { todayInAppTimezone } = await import('@/lib/app-timezone')
    const clearFaelligkeit = status === 'idee' || status === 'verworfen'
    let modus = clearFaelligkeit
      ? null
      : fields.faelligkeit_modus !== undefined
        ? fields.faelligkeit_modus
        : existing.faelligkeit_modus
    if (clearFaelligkeit) modus = null

    const modusTouched =
      fields.faelligkeit_modus !== undefined &&
      fields.faelligkeit_modus !== existing.faelligkeit_modus

    let bezugAm: string | null = null
    if (clearFaelligkeit || !modus || modus !== 'saisonstart') {
      bezugAm = null
    } else if (modusTouched || !existing.faelligkeit_bezug_am) {
      // Fälligkeit neu gesetzt/geändert → nächster Saisonstart ab heute
      bezugAm = todayInAppTimezone()
    } else {
      bezugAm = existing.faelligkeit_bezug_am
    }

    const vacations =
      !clearFaelligkeit && modus && modus !== 'irgendwann'
        ? await getVacations(db)
        : []
    const faelligAm =
      clearFaelligkeit || !modus
        ? null
        : computeFaelligAm(modus, vacations, { bezugYmd: bezugAm })

    const faelligChanged = (existing.faellig_am ?? null) !== (faelligAm ?? null)

    await db
      .prepare(
        `UPDATE optimierungen SET
          titel = ?, notiz = ?, bereich = ?, status = ?, prioritaet = ?,
          faelligkeit_modus = ?, faellig_am = ?, faelligkeit_bezug_am = ?,
          push_reminder_4w_sent = CASE WHEN ? = 1 THEN 0 ELSE COALESCE(push_reminder_4w_sent, 0) END,
          push_reminder_2w_sent = CASE WHEN ? = 1 THEN 0 ELSE COALESCE(push_reminder_2w_sent, 0) END,
          reihenfolge = ?
        WHERE id = ?`
      )
      .bind(
        titel,
        notiz,
        bereich,
        status,
        prioritaet,
        modus,
        faelligAm,
        bezugAm,
        faelligChanged ? 1 : 0,
        faelligChanged ? 1 : 0,
        reihenfolge,
        id
      )
      .run()

    if (fields.links !== undefined) {
      await replaceOptimierungLinks(db, id, fields.links)
    }
    return true
  } catch (error) {
    console.error('Error updateOptimierung:', error)
    return false
  }
}

/** Alle Optimierungen mit Urlaubs-bezogener Fälligkeit neu berechnen */
export async function recalculateAllOptimierungFaelligkeiten(
  db: D1Database
): Promise<number> {
  try {
    const { computeFaelligAm } = await import('@/lib/optimierung-faelligkeit')
    const vacations = await getVacations(db)
    const res = await db
      .prepare(
        `SELECT id, faelligkeit_modus, faelligkeit_bezug_am, faellig_am FROM optimierungen
         WHERE faelligkeit_modus IN ('naechster_urlaub', 'saisonstart')
           AND status NOT IN ('idee', 'verworfen')`
      )
      .all<{
        id: string
        faelligkeit_modus: string
        faelligkeit_bezug_am: string | null
        faellig_am: string | null
      }>()
    const rows = res.results || []
    const statements: D1PreparedStatement[] = []
    for (const row of rows) {
      const modus =
        row.faelligkeit_modus === 'naechster_urlaub' ||
        row.faelligkeit_modus === 'saisonstart'
          ? row.faelligkeit_modus
          : null
      if (!modus) continue
      const faelligAm = computeFaelligAm(modus, vacations, {
        bezugYmd: row.faelligkeit_bezug_am,
      })
      const prev = row.faellig_am ?? null
      if (prev === faelligAm) continue
      statements.push(
        db
          .prepare(
            `UPDATE optimierungen SET
              faellig_am = ?,
              push_reminder_4w_sent = 0,
              push_reminder_2w_sent = 0
             WHERE id = ?`
          )
          .bind(faelligAm, row.id)
      )
    }
    if (statements.length === 0) return 0
    // D1 batch: max. ~100 Statements – in Chunks senden
    const CHUNK = 50
    for (let i = 0; i < statements.length; i += CHUNK) {
      await db.batch(statements.slice(i, i + CHUNK))
    }
    return statements.length
  } catch (error) {
    console.error('Error recalculateAllOptimierungFaelligkeiten:', error)
    return 0
  }
}

export async function listOptimierungFotoR2Keys(
  db: D1Database,
  optimierungId: string
): Promise<string[]> {
  try {
    const res = await db
      .prepare(
        `SELECT r2_object_key FROM optimierungen_fotos
         WHERE optimierung_id = ? AND r2_object_key IS NOT NULL`
      )
      .bind(optimierungId)
      .all<{ r2_object_key: string }>()
    return (res.results || [])
      .map((r) => r.r2_object_key)
      .filter((k) => typeof k === 'string' && k.trim().length > 0)
  } catch (error) {
    console.error('Error listOptimierungFotoR2Keys:', error)
    return []
  }
}

export async function deleteOptimierung(
  db: D1Database,
  id: string
): Promise<{ deleted: boolean; r2Keys: string[] }> {
  try {
    const r2Keys = await listOptimierungFotoR2Keys(db, id)
    const r = await db.prepare('DELETE FROM optimierungen WHERE id = ?').bind(id).run()
    return {
      deleted: r.success && (r.meta?.changes ?? 0) > 0,
      r2Keys,
    }
  } catch (error) {
    console.error('Error deleteOptimierung:', error)
    return { deleted: false, r2Keys: [] }
  }
}

export async function getOptimierungFotos(
  db: D1Database,
  optimierungId: string
): Promise<OptimierungFoto[]> {
  try {
    const res = await db
      .prepare(
        `SELECT * FROM optimierungen_fotos WHERE optimierung_id = ?
         ORDER BY sort_index ASC, created_at ASC`
      )
      .bind(optimierungId)
      .all()
    return ((res.results || []) as Record<string, unknown>[]).map(mapOptimierungFotoRow)
  } catch (error) {
    console.error('Error getOptimierungFotos:', error)
    return []
  }
}

export async function getOptimierungFotoById(
  db: D1Database,
  fotoId: string
): Promise<OptimierungFoto | null> {
  try {
    const row = await db
      .prepare('SELECT * FROM optimierungen_fotos WHERE id = ?')
      .bind(fotoId)
      .first()
    if (!row) return null
    return mapOptimierungFotoRow(row as Record<string, unknown>)
  } catch (error) {
    console.error('Error getOptimierungFotoById:', error)
    return null
  }
}

export function buildOptimierungFotoObjectKey(
  optimierungId: string,
  fotoId: string,
  contentType: string
): string {
  const ct = contentType.toLowerCase()
  const ext = ct.includes('png') ? 'png' : ct.includes('webp') ? 'webp' : 'jpg'
  return `opt/${optimierungId}/${fotoId}.${ext}`
}

export async function createOptimierungFoto(
  db: D1Database,
  opts: {
    optimierung_id: string
    r2_object_key?: string | null
    content_type?: string
  }
): Promise<OptimierungFoto | null> {
  try {
    const countRow = await db
      .prepare(`SELECT COUNT(*) as n FROM optimierungen_fotos WHERE optimierung_id = ?`)
      .bind(opts.optimierung_id)
      .first<{ n: number }>()
    const n = Number(countRow?.n ?? 0)
    const id = crypto.randomUUID()
    await db
      .prepare(
        `INSERT INTO optimierungen_fotos (
          id, optimierung_id, sort_index, r2_object_key, content_type
        ) VALUES (?, ?, ?, ?, ?)`
      )
      .bind(
        id,
        opts.optimierung_id,
        n,
        opts.r2_object_key ?? null,
        opts.content_type ?? 'image/jpeg'
      )
      .run()
    return getOptimierungFotoById(db, id)
  } catch (error) {
    console.error('Error createOptimierungFoto:', error)
    return null
  }
}

export async function updateOptimierungFotoR2(
  db: D1Database,
  fotoId: string,
  r2_object_key: string,
  content_type?: string
): Promise<OptimierungFoto | null> {
  try {
    await db
      .prepare(
        `UPDATE optimierungen_fotos SET r2_object_key = ?,
         content_type = COALESCE(?, content_type)
         WHERE id = ?`
      )
      .bind(r2_object_key, content_type ?? null, fotoId)
      .run()
    return getOptimierungFotoById(db, fotoId)
  } catch (error) {
    console.error('Error updateOptimierungFotoR2:', error)
    return null
  }
}

export async function deleteOptimierungFoto(
  db: D1Database,
  optimierungId: string,
  fotoId: string
): Promise<{ deleted: boolean; r2_object_key: string | null }> {
  try {
    const row = await db
      .prepare(
        `SELECT r2_object_key FROM optimierungen_fotos
         WHERE id = ? AND optimierung_id = ?`
      )
      .bind(fotoId, optimierungId)
      .first<{ r2_object_key: string | null }>()
    if (!row) return { deleted: false, r2_object_key: null }
    const r2Key = row.r2_object_key != null ? String(row.r2_object_key) : null
    await db.prepare('DELETE FROM optimierungen_fotos WHERE id = ?').bind(fotoId).run()
    return { deleted: true, r2_object_key: r2Key }
  } catch (error) {
    console.error('Error deleteOptimierungFoto:', error)
    return { deleted: false, r2_object_key: null }
  }
}

export async function reorderOptimierungen(
  db: D1Database,
  orderedIds: string[]
): Promise<boolean> {
  try {
    for (let i = 0; i < orderedIds.length; i++) {
      await db
        .prepare('UPDATE optimierungen SET reihenfolge = ? WHERE id = ?')
        .bind(i, orderedIds[i])
        .run()
    }
    return true
  } catch (error) {
    console.error('Error reorderOptimierungen:', error)
    return false
  }
}

// --- Rastplätze ---

function mapRastplatzRow(row: Record<string, unknown>): Rastplatz {
  let merkmale: string[] = []
  if (row.merkmale) {
    try {
      merkmale = JSON.parse(String(row.merkmale))
    } catch {
      merkmale = []
    }
  }
  return {
    id: String(row.id),
    name: String(row.name),
    bewertung: String(row.bewertung) as RastplatzBewertung,
    kategorie: String(row.kategorie) as RastplatzKategorie,
    merkmale,
    bemerkungen: row.bemerkungen != null ? String(row.bemerkungen) : null,
    adresse: row.adresse != null ? String(row.adresse) : null,
    ort: row.ort != null ? String(row.ort) : null,
    // Google liefert teils englische Ländernamen (Germany) – Anzeige immer deutsch
    land: germanLandName(row.land != null ? String(row.land) : null),
    bundesland: germanRegionName(row.bundesland != null ? String(row.bundesland) : null),
    lat: Number(row.lat),
    lng: Number(row.lng),
    google_place_id: row.google_place_id != null ? String(row.google_place_id) : null,
    entdeckt_urlaub_id:
      row.entdeckt_urlaub_id != null ? String(row.entdeckt_urlaub_id) : null,
    entdeckt_am: row.entdeckt_am != null ? String(row.entdeckt_am) : null,
    is_archived: !!(row.is_archived ?? 0),
    created_at: String(row.created_at || ''),
    updated_at: row.updated_at != null ? String(row.updated_at) : undefined,
  }
}

export async function getRastplaetze(
  db: D1Database,
  options?: { includeArchived?: boolean }
): Promise<Rastplatz[]> {
  try {
    const includeArchived = options?.includeArchived ?? false
    const query = includeArchived
      ? `SELECT * FROM rastplaetze ORDER BY land, ort, name`
      : `SELECT * FROM rastplaetze WHERE is_archived = 0 ORDER BY land, ort, name`
    const result = await db.prepare(query).all<Record<string, unknown>>()
    return (result.results || []).map((row) => mapRastplatzRow(row))
  } catch (error) {
    console.error('Error fetching rastplaetze:', error)
    return []
  }
}

/** Hub-Travel-Nav: nur Koordinaten/Bewertung, ohne Bemerkungen und Merkmale. */
export async function getRastplaetzeForHub(db: D1Database): Promise<Rastplatz[]> {
  try {
    const result = await db
      .prepare(
        `SELECT id, name, bewertung, lat, lng, google_place_id
         FROM rastplaetze WHERE is_archived = 0`
      )
      .all<Record<string, unknown>>()
    return (result.results || []).map((row) => ({
      id: String(row.id),
      name: String(row.name),
      bewertung: String(row.bewertung) as Rastplatz['bewertung'],
      kategorie: 'sonstiges' as Rastplatz['kategorie'],
      merkmale: [],
      bemerkungen: null,
      adresse: null,
      ort: null,
      land: null,
      bundesland: null,
      lat: Number(row.lat),
      lng: Number(row.lng),
      google_place_id: row.google_place_id != null ? String(row.google_place_id) : null,
      entdeckt_urlaub_id: null,
      entdeckt_am: null,
      is_archived: false,
      created_at: '',
    }))
  } catch (error) {
    console.error('Error fetching rastplaetze for hub:', error)
    return []
  }
}

export async function getRastplatzById(db: D1Database, id: string): Promise<Rastplatz | null> {
  try {
    const row = await db
      .prepare('SELECT * FROM rastplaetze WHERE id = ?')
      .bind(id)
      .first<Record<string, unknown>>()
    if (!row) return null
    return mapRastplatzRow(row)
  } catch (error) {
    console.error('Error fetching rastplatz by id:', error)
    return null
  }
}

export async function createRastplatz(
  db: D1Database,
  data: {
    name: string
    bewertung: RastplatzBewertung
    kategorie: RastplatzKategorie
    merkmale?: string[]
    bemerkungen?: string | null
    adresse?: string | null
    ort?: string | null
    land?: string | null
    bundesland?: string | null
    lat: number
    lng: number
    google_place_id?: string | null
    entdeckt_urlaub_id?: string | null
    entdeckt_am?: string | null
  }
): Promise<Rastplatz | null> {
  try {
    const id = crypto.randomUUID()
    const now = new Date().toISOString()
    await db
      .prepare(
        `INSERT INTO rastplaetze
         (id, name, bewertung, kategorie, merkmale, bemerkungen, adresse, ort, land, bundesland,
          lat, lng, google_place_id, entdeckt_urlaub_id, entdeckt_am, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        id,
        data.name,
        data.bewertung,
        data.kategorie,
        JSON.stringify(data.merkmale ?? []),
        data.bemerkungen ?? null,
        data.adresse ?? null,
        data.ort ?? null,
        data.land ?? null,
        data.bundesland ?? null,
        data.lat,
        data.lng,
        data.google_place_id ?? null,
        data.entdeckt_urlaub_id ?? null,
        data.entdeckt_am ?? now,
        now,
        now
      )
      .run()
    return getRastplatzById(db, id)
  } catch (error) {
    console.error('Error creating rastplatz:', error)
    return null
  }
}

export async function updateRastplatz(
  db: D1Database,
  id: string,
  updates: Partial<{
    name: string
    bewertung: RastplatzBewertung
    kategorie: RastplatzKategorie
    merkmale: string[]
    bemerkungen: string | null
    adresse: string | null
    ort: string | null
    land: string | null
    bundesland: string | null
    lat: number
    lng: number
    google_place_id: string | null
    is_archived: boolean
  }>
): Promise<Rastplatz | null> {
  try {
    const fields: string[] = []
    const values: (string | number | null)[] = []

    if (updates.name !== undefined) {
      fields.push('name = ?')
      values.push(updates.name)
    }
    if (updates.bewertung !== undefined) {
      fields.push('bewertung = ?')
      values.push(updates.bewertung)
    }
    if (updates.kategorie !== undefined) {
      fields.push('kategorie = ?')
      values.push(updates.kategorie)
    }
    if (updates.merkmale !== undefined) {
      fields.push('merkmale = ?')
      values.push(JSON.stringify(updates.merkmale))
    }
    if (updates.bemerkungen !== undefined) {
      fields.push('bemerkungen = ?')
      values.push(updates.bemerkungen)
    }
    if (updates.adresse !== undefined) {
      fields.push('adresse = ?')
      values.push(updates.adresse)
    }
    if (updates.ort !== undefined) {
      fields.push('ort = ?')
      values.push(updates.ort)
    }
    if (updates.land !== undefined) {
      fields.push('land = ?')
      values.push(updates.land)
    }
    if (updates.bundesland !== undefined) {
      fields.push('bundesland = ?')
      values.push(updates.bundesland)
    }
    if (updates.lat !== undefined) {
      fields.push('lat = ?')
      values.push(updates.lat)
    }
    if (updates.lng !== undefined) {
      fields.push('lng = ?')
      values.push(updates.lng)
    }
    if (updates.google_place_id !== undefined) {
      fields.push('google_place_id = ?')
      values.push(updates.google_place_id)
    }
    if (updates.is_archived !== undefined) {
      fields.push('is_archived = ?')
      values.push(updates.is_archived ? 1 : 0)
    }

    if (fields.length === 0) return getRastplatzById(db, id)

    fields.push("updated_at = datetime('now')")
    values.push(id)

    await db
      .prepare(`UPDATE rastplaetze SET ${fields.join(', ')} WHERE id = ?`)
      .bind(...values)
      .run()
    return getRastplatzById(db, id)
  } catch (error) {
    console.error('Error updating rastplatz:', error)
    return null
  }
}

export async function archiveRastplatz(db: D1Database, id: string): Promise<boolean> {
  const updated = await updateRastplatz(db, id, { is_archived: true })
  return updated != null
}

export async function deleteRastplatz(db: D1Database, id: string): Promise<boolean> {
  try {
    const r = await db.prepare('DELETE FROM rastplaetze WHERE id = ?').bind(id).run()
    return r.success && (r.meta?.changes ?? 0) > 0
  } catch (error) {
    console.error('Error deleting rastplatz:', error)
    return false
  }
}

// --- Web Push Subscriptions ---

export async function upsertPushSubscription(
  db: D1Database,
  userId: string,
  subscription: { endpoint: string; keys: { p256dh: string; auth: string } }
): Promise<boolean> {
  try {
    const existing = await db
      .prepare('SELECT id FROM push_subscriptions WHERE endpoint = ?')
      .bind(subscription.endpoint)
      .first<{ id: string }>()
    const json = JSON.stringify(subscription)
    if (existing?.id) {
      await db
        .prepare(
          `UPDATE push_subscriptions SET user_id = ?, subscription_json = ?, updated_at = datetime('now') WHERE id = ?`
        )
        .bind(userId, json, existing.id)
        .run()
      return true
    }
    const id = crypto.randomUUID()
    await db
      .prepare(
        `INSERT INTO push_subscriptions (id, user_id, endpoint, subscription_json) VALUES (?, ?, ?, ?)`
      )
      .bind(id, userId, subscription.endpoint, json)
      .run()
    return true
  } catch (error) {
    console.error('Error upserting push subscription:', error)
    return false
  }
}

export async function deletePushSubscriptionByEndpoint(
  db: D1Database,
  endpoint: string
): Promise<boolean> {
  try {
    await db.prepare('DELETE FROM push_subscriptions WHERE endpoint = ?').bind(endpoint).run()
    return true
  } catch (error) {
    console.error('Error deleting push subscription:', error)
    return false
  }
}

export async function getPushSubscriptionsForUser(
  db: D1Database,
  userId: string
): Promise<PushSubscriptionRow[]> {
  try {
    const result = await db
      .prepare('SELECT * FROM push_subscriptions WHERE user_id = ?')
      .bind(userId)
      .all<PushSubscriptionRow>()
    return result.results || []
  } catch (error) {
    console.error('Error fetching push subscriptions:', error)
    return []
  }
}

export async function getAllPushSubscriptions(db: D1Database): Promise<PushSubscriptionRow[]> {
  try {
    const result = await db.prepare('SELECT * FROM push_subscriptions').all<PushSubscriptionRow>()
    return result.results || []
  } catch (error) {
    console.error('Error fetching all push subscriptions:', error)
    return []
  }
}

export * from './db-wartung'
export * from './db-verbrauch'
