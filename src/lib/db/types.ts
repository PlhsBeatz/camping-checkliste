/**
 * Gemeinsame Typen der D1-Datenbankschicht
 */

import type { ChecklisteHubAnlass } from '../checkliste-hub-anlass'
import type { MengenRegel } from '../packing-quantity'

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
  /** Team, dem der Urlaub gehört (#403); aus `SELECT *` */
  mandant_id?: string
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
  /** Kommt für kommende Urlaube infrage (steht in der Liste); unabhängig vom Archiv */
  aufwunschliste: boolean
  /** Lieblingsplatz (Stern) – gespeichert zusammen mit `aufwunschliste`, siehe `campingplatz-formular.ts` */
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
/** Campingplatz in der Urlaubsliste: zusammengefasst über alle Aufenthalte auf diesem Platz im Urlaub */
export interface UrlaubCampingplatz
  extends Pick<Campingplatz, 'id' | 'name' | 'land' | 'ort' | 'photo_name' | 'cover_foto_id' | 'cover_google_photo_name'> {
  /** Anfahrt von zu Hause laut Routen-Cache der angemeldeten Person */
  anfahrt_km: number | null
  /** Frühester Beginn / spätestes Ende der Aufenthalte (YYYY-MM-DD) */
  aufenthalt_von: string | null
  aufenthalt_bis: string | null
  /** Der Status, der am ehesten Aufmerksamkeit braucht; `null` = mindestens ein Aufenthalt ohne Buchung */
  buchungsstatus: string | null
}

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

export type UserRole = import('../user-roles').UserRole

export interface User {
  id: string
  email: string
  password_hash: string
  // `users.role`/`users.mitreisender_id` sind Altspalten ohne Bedeutung (#403): Rolle und Mitreisender je Team
  // stehen in `mandant_mitglieder`. Die Spalten fallen mit dem Basisschema (#356) weg.

  password_reset_token?: string | null
  password_reset_expires?: string | null
  /** Nach Admin-Passwort-Reset: User muss beim nächsten Login Passwort ändern */
  must_change_password?: number
  /** Sitzungs-Widerruf (Migration 0079), siehe db/token-version.ts */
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
  /** Einladendes Team */
  mandant_id: string
  mitreisender_id: string
  /** Rolle beim Annehmen; 'owner' nur über Einladungen des Betreibers (#410) */
  role: import('../user-roles').InvitableRole | 'owner'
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
