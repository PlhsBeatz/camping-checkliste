-- Basisschema 2.0.0 (#356): ersetzt für neue Datenbanken die Migrationskette bis 0098_laender_iso_codes.sql.
--
-- Erzeugt am 20.12.2026 aus Staging (Schema der Produktion + alle Migrationen bis 0098_laender_iso_codes.sql),
-- ohne Nutzdaten, mit der Spaltenreihenfolge der Produktion; ohne die verwaiste Tabelle
-- `packliste_share_links` (siehe migrations/README.md). Startdaten wie in der Kette: Team
-- `mandant_bestand` (0083, Default aller `mandant_id`-Spalten) mit allen Modulen (0096).
-- Geprüft gegen die frühere Kette (Schema-Snapshot + Migrationen): Tabellen, Spalten,
-- Fremdschlüssel, Indizes, Trigger und Startdaten identisch (src/lib/__tests__/migrations.test.ts).
--
-- Nicht von Hand einspielen und nie in eine bestehende Datenbank: `node scripts/db-neu-aufsetzen.mjs`
-- prüft, dass die Datenbank leer ist, spielt diese Datei ein und danach `migrations apply` für neuere
-- Migrationen. Nie ändern – Korrekturen immer als neue Migration in migrations/.

PRAGMA defer_foreign_keys=TRUE;

CREATE TABLE ausruestungsgegenstaende (
    id TEXT PRIMARY KEY,
    was TEXT NOT NULL,
    kategorie_id TEXT NOT NULL,
    transport_id TEXT,
    einzelgewicht REAL,
    standard_anzahl INTEGER NOT NULL DEFAULT 1,
    status TEXT NOT NULL DEFAULT 'Normal',
    details TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')), mitreisenden_typ TEXT NOT NULL DEFAULT 'pauschal' CHECK (mitreisenden_typ IN ('pauschal', 'alle', 'ausgewaehlte')), is_standard INTEGER DEFAULT 0, erst_abreisetag_gepackt INTEGER NOT NULL DEFAULT 0, in_pauschale_inbegriffen INTEGER DEFAULT 0, mengenregel TEXT, anschaffungsdatum TEXT, ausgemustert_am TEXT, ersetzt_durch_id TEXT, mandant_id TEXT NOT NULL DEFAULT 'mandant_bestand', katalog_artikel_id TEXT,
    CHECK (einzelgewicht >= 0 OR einzelgewicht IS NULL),
    CHECK (standard_anzahl >= 0),
    CHECK (status IN ('Normal', 'Ausgemustert', 'Fest Installiert', 'Immer gepackt')),
    FOREIGN KEY (kategorie_id) REFERENCES kategorien(id) ON DELETE RESTRICT,
    FOREIGN KEY (transport_id) REFERENCES transportmittel(id) ON DELETE SET NULL
);

CREATE TABLE kategorien (
    id TEXT PRIMARY KEY,
    titel TEXT NOT NULL,
    hauptkategorie_id TEXT NOT NULL,
    reihenfolge INTEGER,
    pauschalgewicht REAL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')), pauschal_pro_person INTEGER DEFAULT 0, pauschal_transport_id TEXT REFERENCES transportmittel(id) ON DELETE SET NULL, mandant_id TEXT NOT NULL DEFAULT 'mandant_bestand', katalog_id TEXT,
    UNIQUE (hauptkategorie_id, titel),
    FOREIGN KEY (hauptkategorie_id) REFERENCES hauptkategorien(id) ON DELETE RESTRICT
);

CREATE TABLE transportmittel (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL UNIQUE,
    zul_gesamtgewicht REAL NOT NULL,
    eigengewicht REAL NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')), fest_installiert_mitrechnen INTEGER NOT NULL DEFAULT 0, icon TEXT, fahrzeugtyp TEXT NOT NULL DEFAULT 'auto', hersteller TEXT, modell TEXT, max_stuetzlast REAL, max_traglast REAL, aktiv_von TEXT, aktiv_bis TEXT, ersetzt_durch_id TEXT REFERENCES transportmittel(id) ON DELETE SET NULL, traeger_transport_id TEXT REFERENCES transportmittel(id) ON DELETE SET NULL, gruppe_id TEXT REFERENCES mitreisenden_gruppe(id) ON DELETE SET NULL, urlaub_standard INTEGER NOT NULL DEFAULT 0, baujahr INTEGER, laenge_m REAL, breite_m REAL, grundriss_json TEXT, grundriss_bild_r2_key TEXT, grundriss_bild_content_type TEXT, laenge_gesamt_m REAL, laenge_aufbau_m REAL, deichsel_im_bild INTEGER, mass_hinweis TEXT, mandant_id TEXT NOT NULL DEFAULT 'mandant_bestand',
    CHECK (zul_gesamtgewicht > 0),
    CHECK (eigengewicht >= 0)
);

CREATE TABLE ausruestungsgegenstaende_links (
    id TEXT PRIMARY KEY,
    gegenstand_id TEXT NOT NULL,
    url TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')), mandant_id TEXT NOT NULL DEFAULT 'mandant_bestand',
    FOREIGN KEY (gegenstand_id) REFERENCES ausruestungsgegenstaende(id) ON DELETE CASCADE
);

CREATE TABLE mitreisende (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    user_id TEXT UNIQUE,
    is_default_member INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
, farbe TEXT, gruppe_id TEXT REFERENCES mitreisenden_gruppe(id), personentyp TEXT NOT NULL DEFAULT 'erwachsen', koerpergewicht REAL, mandant_id TEXT NOT NULL DEFAULT 'mandant_bestand');

CREATE TABLE urlaube (
    id TEXT PRIMARY KEY,
    titel TEXT NOT NULL,
    startdatum TEXT NOT NULL,
    abfahrtdatum TEXT,
    enddatum TEXT,
    reiseziel_name TEXT,
    reiseziel_adresse TEXT,
    land_region TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
, packliste_default_ansicht TEXT DEFAULT 'packliste', push_verbrauch_endstand_sent INTEGER NOT NULL DEFAULT 0, mandant_id TEXT NOT NULL DEFAULT 'mandant_bestand');

CREATE TABLE urlaub_mitreisende (
    urlaub_id TEXT NOT NULL,
    mitreisender_id TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')), transport_id TEXT REFERENCES transportmittel(id) ON DELETE SET NULL, mandant_id TEXT NOT NULL DEFAULT 'mandant_bestand',
    PRIMARY KEY (urlaub_id, mitreisender_id),
    FOREIGN KEY (urlaub_id) REFERENCES urlaube(id) ON DELETE CASCADE,
    FOREIGN KEY (mitreisender_id) REFERENCES mitreisende(id) ON DELETE CASCADE
);

CREATE TABLE packlisten (
    id TEXT PRIMARY KEY,
    urlaub_id TEXT NOT NULL UNIQUE,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')), mandant_id TEXT NOT NULL DEFAULT 'mandant_bestand',
    FOREIGN KEY (urlaub_id) REFERENCES urlaube(id) ON DELETE CASCADE
);

CREATE TABLE packlisten_eintraege (
    id TEXT PRIMARY KEY,
    packliste_id TEXT NOT NULL,
    gegenstand_id TEXT NOT NULL,
    anzahl INTEGER NOT NULL,
    gepackt INTEGER NOT NULL DEFAULT 0,
    bemerkung TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')), transport_id TEXT, gepackt_vorgemerkt INTEGER NOT NULL DEFAULT 0, gepackt_vorgemerkt_durch TEXT, pauschal_gruppen_modus TEXT DEFAULT 'einmal', verantwortliche_gruppe_id TEXT, einzelgewicht_override REAL, mandant_id TEXT NOT NULL DEFAULT 'mandant_bestand',
    UNIQUE (packliste_id, gegenstand_id),
    CHECK (anzahl >= 0),
    FOREIGN KEY (packliste_id) REFERENCES packlisten(id) ON DELETE CASCADE,
    FOREIGN KEY (gegenstand_id) REFERENCES ausruestungsgegenstaende(id) ON DELETE RESTRICT
);

CREATE TABLE packlisten_eintrag_mitreisende (
    packlisten_eintrag_id TEXT NOT NULL,
    mitreisender_id TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')), gepackt INTEGER NOT NULL DEFAULT 0, anzahl INTEGER, gepackt_vorgemerkt INTEGER NOT NULL DEFAULT 0, transport_id TEXT, einzelgewicht_override REAL, mandant_id TEXT NOT NULL DEFAULT 'mandant_bestand',
    PRIMARY KEY (packlisten_eintrag_id, mitreisender_id),
    FOREIGN KEY (packlisten_eintrag_id) REFERENCES packlisten_eintraege(id) ON DELETE CASCADE,
    FOREIGN KEY (mitreisender_id) REFERENCES mitreisende(id) ON DELETE CASCADE
);

CREATE TABLE vorlagen_eintraege (
    vorlage_id TEXT NOT NULL,
    gegenstand_id TEXT NOT NULL,
    anzahl INTEGER,
    created_at TEXT NOT NULL DEFAULT (datetime('now')), mandant_id TEXT NOT NULL DEFAULT 'mandant_bestand',
    PRIMARY KEY (vorlage_id, gegenstand_id),
    CHECK (anzahl >= 0 OR anzahl IS NULL),
    FOREIGN KEY (vorlage_id) REFERENCES packlisten_vorlagen(id) ON DELETE CASCADE,
    FOREIGN KEY (gegenstand_id) REFERENCES ausruestungsgegenstaende(id) ON DELETE CASCADE
);

CREATE TABLE ausruestungsgegenstaende_standard_mitreisende (
    gegenstand_id TEXT NOT NULL,
    mitreisender_id TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')), mandant_id TEXT NOT NULL DEFAULT 'mandant_bestand',
    PRIMARY KEY (gegenstand_id, mitreisender_id),
    FOREIGN KEY (gegenstand_id) REFERENCES ausruestungsgegenstaende(id) ON DELETE CASCADE,
    FOREIGN KEY (mitreisender_id) REFERENCES mitreisende(id) ON DELETE CASCADE
);

CREATE TABLE tags (
  id TEXT PRIMARY KEY,
  titel TEXT NOT NULL,
  farbe TEXT,
  icon TEXT,
  beschreibung TEXT,
  created_at TEXT DEFAULT (datetime('now'))
, tag_kategorie_id TEXT REFERENCES tag_kategorien(id) ON DELETE RESTRICT, reihenfolge INTEGER, mandant_id TEXT NOT NULL DEFAULT 'mandant_bestand');

CREATE TABLE ausruestungsgegenstaende_tags (
  gegenstand_id TEXT NOT NULL,
  tag_id TEXT NOT NULL, mandant_id TEXT NOT NULL DEFAULT 'mandant_bestand',
  PRIMARY KEY (gegenstand_id, tag_id),
  FOREIGN KEY (gegenstand_id) REFERENCES ausruestungsgegenstaende(id) ON DELETE CASCADE,
  FOREIGN KEY (tag_id) REFERENCES tags(id) ON DELETE CASCADE
);

CREATE TABLE transportmittel_festgewicht_manuell (
    id TEXT PRIMARY KEY,
    transport_id TEXT NOT NULL,
    titel TEXT NOT NULL,
    gewicht REAL NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')), mandant_id TEXT NOT NULL DEFAULT 'mandant_bestand',
    CHECK (gewicht >= 0),
    FOREIGN KEY (transport_id) REFERENCES transportmittel(id) ON DELETE CASCADE
);

CREATE TABLE mitreisende_berechtigungen (
    mitreisender_id TEXT NOT NULL,
    berechtigung TEXT NOT NULL, mandant_id TEXT NOT NULL DEFAULT 'mandant_bestand',
    PRIMARY KEY (mitreisender_id, berechtigung),
    FOREIGN KEY (mitreisender_id) REFERENCES mitreisende(id) ON DELETE CASCADE
);

CREATE TABLE packlisten_eintraege_temporaer (
    id TEXT PRIMARY KEY,
    packliste_id TEXT NOT NULL,
    was TEXT NOT NULL,
    kategorie_id TEXT NOT NULL,
    anzahl INTEGER NOT NULL DEFAULT 1,
    gepackt INTEGER NOT NULL DEFAULT 0,
    gepackt_vorgemerkt INTEGER NOT NULL DEFAULT 0,
    gepackt_vorgemerkt_durch TEXT,
    bemerkung TEXT,
    transport_id TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')), pauschal_gruppen_modus TEXT DEFAULT 'einmal', verantwortliche_gruppe_id TEXT, einzelgewicht REAL, mandant_id TEXT NOT NULL DEFAULT 'mandant_bestand',
    FOREIGN KEY (packliste_id) REFERENCES packlisten(id) ON DELETE CASCADE,
    FOREIGN KEY (kategorie_id) REFERENCES kategorien(id),
    CHECK (anzahl >= 0)
);

CREATE TABLE packlisten_eintrag_mitreisende_temporaer (
    packlisten_eintrag_id TEXT NOT NULL,
    mitreisender_id TEXT NOT NULL,
    gepackt INTEGER NOT NULL DEFAULT 0,
    gepackt_vorgemerkt INTEGER NOT NULL DEFAULT 0,
    anzahl INTEGER,
    transport_id TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')), einzelgewicht_override REAL, mandant_id TEXT NOT NULL DEFAULT 'mandant_bestand',
    PRIMARY KEY (packlisten_eintrag_id, mitreisender_id),
    FOREIGN KEY (packlisten_eintrag_id) REFERENCES packlisten_eintraege_temporaer(id) ON DELETE CASCADE,
    FOREIGN KEY (mitreisender_id) REFERENCES mitreisende(id) ON DELETE CASCADE
);

CREATE TABLE campingplaetze (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    land TEXT NOT NULL,
    bundesland TEXT,
    ort TEXT NOT NULL,
    webseite TEXT,
    video_link TEXT,
    platz_typ TEXT NOT NULL CHECK (platz_typ IN ('Durchreise', 'Urlaubsplatz', 'Stellplatz')),
    pros TEXT,
    cons TEXT,
    adresse TEXT,
    lat REAL,
    lng REAL,
    is_archived INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
, photo_name TEXT, aufwunschliste INTEGER NOT NULL DEFAULT 1, top_favorit INTEGER NOT NULL DEFAULT 0, platzplan_url TEXT, platzplan_url_vorlage TEXT, platzplan_hinweis TEXT, google_place_id TEXT, telefon TEXT, oeffnungszeiten TEXT, daten_geprueft_am TEXT, mandant_id TEXT NOT NULL DEFAULT 'mandant_bestand');

CREATE TABLE campingplatz_routen_cache (
    user_id TEXT NOT NULL,
    campingplatz_id TEXT NOT NULL,
    distance_km REAL NOT NULL,
    duration_min REAL NOT NULL,
    provider TEXT NOT NULL CHECK (provider IN ('google', 'haversine')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')), encoded_polyline TEXT, return_encoded_polyline TEXT,
    PRIMARY KEY (user_id, campingplatz_id),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (campingplatz_id) REFERENCES campingplaetze(id) ON DELETE CASCADE
);

CREATE TABLE tag_kategorien (
  id TEXT PRIMARY KEY,
  titel TEXT NOT NULL,
  reihenfolge INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
, mandant_id TEXT NOT NULL DEFAULT 'mandant_bestand');

CREATE TABLE checklisten (
    id TEXT PRIMARY KEY,
    titel TEXT NOT NULL,
    reihenfolge INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
, hub_anlass TEXT NOT NULL DEFAULT 'keine', mandant_id TEXT NOT NULL DEFAULT 'mandant_bestand');

CREATE TABLE checklisten_kategorien (
    id TEXT PRIMARY KEY,
    checklist_id TEXT NOT NULL,
    titel TEXT NOT NULL,
    reihenfolge INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')), mandant_id TEXT NOT NULL DEFAULT 'mandant_bestand',
    FOREIGN KEY (checklist_id) REFERENCES checklisten(id) ON DELETE CASCADE
);

CREATE TABLE checklisten_eintraege (
    id TEXT PRIMARY KEY,
    checklist_id TEXT NOT NULL,
    kategorie_id TEXT NOT NULL,
    text TEXT NOT NULL,
    reihenfolge INTEGER NOT NULL DEFAULT 0,
    erledigt INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')), mandant_id TEXT NOT NULL DEFAULT 'mandant_bestand',
    FOREIGN KEY (checklist_id) REFERENCES checklisten(id) ON DELETE CASCADE,
    FOREIGN KEY (kategorie_id) REFERENCES checklisten_kategorien(id) ON DELETE CASCADE
);

CREATE TABLE campingplatz_fotos (
  id TEXT PRIMARY KEY NOT NULL,
  campingplatz_id TEXT NOT NULL,
  sort_index INTEGER NOT NULL DEFAULT 0,
  is_cover INTEGER NOT NULL DEFAULT 0,
  source TEXT NOT NULL CHECK (source IN ('google', 'upload')),
  google_photo_name TEXT,
  r2_object_key TEXT,
  content_type TEXT NOT NULL DEFAULT 'image/jpeg',
  google_attributions_json TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')), mandant_id TEXT NOT NULL DEFAULT 'mandant_bestand',
  FOREIGN KEY (campingplatz_id) REFERENCES campingplaetze(id) ON DELETE CASCADE
);

CREATE TABLE integration_tokens (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    token_hash TEXT NOT NULL UNIQUE,
    token_prefix TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    last_used_at TEXT,
    revoked_at TEXT
, purpose TEXT NOT NULL DEFAULT 'api', mandant_id TEXT NOT NULL DEFAULT 'mandant_bestand');

CREATE TABLE integration_webhooks (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    url TEXT NOT NULL,
    signing_secret TEXT NOT NULL,
    enabled_events TEXT NOT NULL DEFAULT '[]',
    enabled INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
, mandant_id TEXT NOT NULL DEFAULT 'mandant_bestand');

CREATE TABLE integration_vacation_state (
    vacation_id TEXT PRIMARY KEY,
    percent INTEGER NOT NULL DEFAULT 0,
    complete INTEGER NOT NULL DEFAULT 0,
    phase TEXT NOT NULL DEFAULT 'planning',
    last_progress_event_percent INTEGER,
    departure_approaching_sent INTEGER NOT NULL DEFAULT 0,
    departure_day_sent INTEGER NOT NULL DEFAULT 0,
    trip_started_sent INTEGER NOT NULL DEFAULT 0,
    trip_ended_sent INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL DEFAULT (datetime('now')), packed INTEGER, total INTEGER, mandant_id TEXT NOT NULL DEFAULT 'mandant_bestand',
    FOREIGN KEY (vacation_id) REFERENCES urlaube(id) ON DELETE CASCADE
);

CREATE TABLE integration_webhook_deliveries (
    id TEXT PRIMARY KEY,
    webhook_id TEXT NOT NULL,
    event_type TEXT NOT NULL,
    event_id TEXT NOT NULL,
    vacation_id TEXT,
    http_status INTEGER,
    success INTEGER NOT NULL DEFAULT 0,
    error_message TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')), mandant_id TEXT NOT NULL DEFAULT 'mandant_bestand',
    FOREIGN KEY (webhook_id) REFERENCES integration_webhooks(id) ON DELETE CASCADE
);

CREATE TABLE "urlaub_campingplaetze" (
    id TEXT PRIMARY KEY,
    urlaub_id TEXT NOT NULL,
    campingplatz_id TEXT NOT NULL,
    start_datum TEXT,
    end_datum TEXT,
    notizen TEXT,
    sort_index INTEGER,
    created_at TEXT NOT NULL DEFAULT (datetime('now')), platznummer TEXT, buchungsnummer TEXT, buchungsstatus TEXT, checkin_zeit TEXT, checkout_zeit TEXT, zugangscode TEXT, unterkunftstyp TEXT, preis_gesamt REAL, waehrung TEXT DEFAULT 'EUR', anzahlung_betrag REAL, restzahlung_faellig_am TEXT, buchungsdatum TEXT, stornierungsfrist TEXT, extras_json TEXT, kontakt_platz TEXT, notizen_buchung TEXT, push_restzahlung_30d_sent INTEGER NOT NULL DEFAULT 0, buchung_abreise_extra_tag INTEGER NOT NULL DEFAULT 0, buchung_end_datum TEXT, stellplatz_lat REAL, stellplatz_lng REAL, wohnwagen_heading_deg REAL, mandant_id TEXT NOT NULL DEFAULT 'mandant_bestand',
    FOREIGN KEY (urlaub_id) REFERENCES urlaube(id) ON DELETE CASCADE,
    FOREIGN KEY (campingplatz_id) REFERENCES campingplaetze(id) ON DELETE CASCADE
);

CREATE TABLE campingplatz_segment_routen_cache (
    from_campingplatz_id TEXT NOT NULL,
    to_campingplatz_id TEXT NOT NULL,
    distance_km REAL NOT NULL,
    duration_min REAL NOT NULL,
    provider TEXT NOT NULL CHECK (provider IN ('google', 'haversine')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')), encoded_polyline TEXT,
    PRIMARY KEY (from_campingplatz_id, to_campingplatz_id),
    FOREIGN KEY (from_campingplatz_id) REFERENCES campingplaetze(id) ON DELETE CASCADE,
    FOREIGN KEY (to_campingplatz_id) REFERENCES campingplaetze(id) ON DELETE CASCADE
);

CREATE TABLE mitreisenden_gruppe (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    sort_order INTEGER NOT NULL DEFAULT 0,
    ist_standard_familie INTEGER NOT NULL DEFAULT 0,
    urlaub_standard_mitnehmen INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
, mandant_id TEXT NOT NULL DEFAULT 'mandant_bestand');

CREATE TABLE "users" (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('system_admin', 'admin', 'standard')),
    mitreisender_id TEXT UNIQUE,
    password_reset_token TEXT,
    password_reset_expires TEXT,
    must_change_password INTEGER NOT NULL DEFAULT 0,
    heimat_adresse TEXT,
    heimat_lat REAL,
    heimat_lng REAL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')), push_notifications_enabled INTEGER NOT NULL DEFAULT 0, push_rastplatz_nearby INTEGER NOT NULL DEFAULT 1, reise_gps_mode TEXT NOT NULL DEFAULT 'auto', push_optimierung_faelligkeit INTEGER NOT NULL DEFAULT 1, push_wartung_faellig INTEGER NOT NULL DEFAULT 1, push_restzahlung INTEGER NOT NULL DEFAULT 1, push_verbrauch_endstand INTEGER NOT NULL DEFAULT 1, push_feedback INTEGER NOT NULL DEFAULT 0, push_feedback_mode TEXT NOT NULL DEFAULT 'done', token_version INTEGER NOT NULL DEFAULT 0, ist_betreiber INTEGER NOT NULL DEFAULT 0, email_verifiziert_am TEXT, sprache TEXT, geloescht_am TEXT, letzter_mandant_id TEXT,
    FOREIGN KEY (mitreisender_id) REFERENCES mitreisende(id) ON DELETE SET NULL
);

CREATE TABLE "einladungen" (
    id TEXT PRIMARY KEY,
    token TEXT NOT NULL UNIQUE,
    mitreisender_id TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('admin', 'standard')),
    erstellt_von TEXT,
    eingeladen_am TEXT NOT NULL DEFAULT (datetime('now')),
    angenommen_am TEXT,
    ablauf TEXT, mandant_id TEXT NOT NULL DEFAULT 'mandant_bestand', als_inhaber INTEGER NOT NULL DEFAULT 0,
    FOREIGN KEY (mitreisender_id) REFERENCES mitreisende(id) ON DELETE CASCADE,
    FOREIGN KEY (erstellt_von) REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE packlisten_eintrag_gruppen (
    id TEXT PRIMARY KEY,
    packlisten_eintrag_id TEXT NOT NULL,
    gruppe_id TEXT NOT NULL,
    gepackt INTEGER NOT NULL DEFAULT 0,
    gepackt_vorgemerkt INTEGER NOT NULL DEFAULT 0,
    gepackt_vorgemerkt_durch TEXT,
    anzahl INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')), mandant_id TEXT NOT NULL DEFAULT 'mandant_bestand',
    FOREIGN KEY (packlisten_eintrag_id) REFERENCES packlisten_eintraege(id) ON DELETE CASCADE,
    FOREIGN KEY (gruppe_id) REFERENCES mitreisenden_gruppe(id) ON DELETE CASCADE,
    UNIQUE(packlisten_eintrag_id, gruppe_id),
    CHECK (anzahl >= 0)
);

CREATE TABLE packlisten_eintrag_gruppen_temporaer (
    id TEXT PRIMARY KEY,
    packlisten_eintrag_id TEXT NOT NULL,
    gruppe_id TEXT NOT NULL,
    gepackt INTEGER NOT NULL DEFAULT 0,
    gepackt_vorgemerkt INTEGER NOT NULL DEFAULT 0,
    gepackt_vorgemerkt_durch TEXT,
    anzahl INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')), mandant_id TEXT NOT NULL DEFAULT 'mandant_bestand',
    FOREIGN KEY (packlisten_eintrag_id) REFERENCES packlisten_eintraege_temporaer(id) ON DELETE CASCADE,
    FOREIGN KEY (gruppe_id) REFERENCES mitreisenden_gruppe(id) ON DELETE CASCADE,
    UNIQUE(packlisten_eintrag_id, gruppe_id),
    CHECK (anzahl >= 0)
);

CREATE TABLE rastplaetze (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    bewertung TEXT NOT NULL CHECK (bewertung IN ('empfehlung', 'no_go')),
    kategorie TEXT NOT NULL CHECK (kategorie IN ('rastplatz', 'tankstelle', 'parkplatz', 'autohof', 'restaurant', 'sonstiges')),
    merkmale TEXT,
    bemerkungen TEXT,
    adresse TEXT,
    ort TEXT,
    land TEXT,
    bundesland TEXT,
    lat REAL NOT NULL,
    lng REAL NOT NULL,
    google_place_id TEXT,
    entdeckt_urlaub_id TEXT,
    entdeckt_am TEXT,
    is_archived INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')), mandant_id TEXT NOT NULL DEFAULT 'mandant_bestand',
    FOREIGN KEY (entdeckt_urlaub_id) REFERENCES urlaube(id) ON DELETE SET NULL
);

CREATE TABLE push_subscriptions (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    endpoint TEXT NOT NULL UNIQUE,
    subscription_json TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS d1_migrations(
		id         INTEGER PRIMARY KEY AUTOINCREMENT,
		name       TEXT UNIQUE,
		applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL
);

CREATE TABLE optimierungen (
    id TEXT PRIMARY KEY,
    titel TEXT NOT NULL,
    notiz TEXT,
    bereich TEXT NOT NULL DEFAULT 'ausstattung',
    status TEXT NOT NULL DEFAULT 'idee',
    prioritaet TEXT,
    zeitfenster TEXT,
    zeit_jahr INTEGER,
    zeit_notiz TEXT,
    reihenfolge INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
, faelligkeit_modus TEXT, faellig_am TEXT, faelligkeit_bezug_am TEXT, push_reminder_4w_sent INTEGER NOT NULL DEFAULT 0, push_reminder_2w_sent INTEGER NOT NULL DEFAULT 0, mandant_id TEXT NOT NULL DEFAULT 'mandant_bestand');

CREATE TABLE optimierungen_links (
    id TEXT PRIMARY KEY,
    optimierung_id TEXT NOT NULL,
    url TEXT NOT NULL,
    reihenfolge INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')), mandant_id TEXT NOT NULL DEFAULT 'mandant_bestand',
    FOREIGN KEY (optimierung_id) REFERENCES optimierungen(id) ON DELETE CASCADE
);

CREATE TABLE optimierungen_fotos (
    id TEXT PRIMARY KEY,
    optimierung_id TEXT NOT NULL,
    sort_index INTEGER NOT NULL DEFAULT 0,
    r2_object_key TEXT,
    content_type TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')), mandant_id TEXT NOT NULL DEFAULT 'mandant_bestand',
    FOREIGN KEY (optimierung_id) REFERENCES optimierungen(id) ON DELETE CASCADE
);

CREATE TABLE faelligkeiten (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    kategorie TEXT NOT NULL DEFAULT 'sonstiges'
        CHECK (kategorie IN ('sicherheit', 'fahrzeug', 'ausruestung', 'versicherung', 'sonstiges')),
    typ TEXT NOT NULL DEFAULT 'festes_datum'
        CHECK (typ IN ('festes_datum', 'intervall', 'alter_anzeige', 'historie_mit_intervall')),
    equipment_id TEXT,
    transport_id TEXT,
    bezug_datum TEXT,
    gueltig_bis TEXT,
    letzte_erledigung_am TEXT,
    naechste_faelligkeit TEXT,
    intervall_einheit TEXT CHECK (intervall_einheit IS NULL OR intervall_einheit IN ('tage', 'monate', 'jahre')),
    intervall_wert INTEGER,
    warnung_tage_vorher INTEGER NOT NULL DEFAULT 30,
    sicherheitsrelevant INTEGER NOT NULL DEFAULT 0,
    quittierung_erforderlich INTEGER NOT NULL DEFAULT 0,
    push_reminder_sent INTEGER NOT NULL DEFAULT 0,
    notizen TEXT,
    is_archived INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')), intervall_rhythmus TEXT NOT NULL DEFAULT 'taggenau'
  CHECK (intervall_rhythmus IN ('taggenau', 'monatsende')), initial_erledigung_am TEXT, push_due_sent INTEGER NOT NULL DEFAULT 0, mandant_id TEXT NOT NULL DEFAULT 'mandant_bestand',
    FOREIGN KEY (equipment_id) REFERENCES ausruestungsgegenstaende(id) ON DELETE SET NULL,
    FOREIGN KEY (transport_id) REFERENCES transportmittel(id) ON DELETE SET NULL
);

CREATE TABLE faelligkeiten_historie (
    id TEXT PRIMARY KEY,
    faelligkeit_id TEXT NOT NULL,
    ereignis_typ TEXT NOT NULL CHECK (ereignis_typ IN ('erledigt', 'quittiert', 'notiz')),
    datum TEXT NOT NULL,
    user_id TEXT,
    notiz TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')), mandant_id TEXT NOT NULL DEFAULT 'mandant_bestand',
    FOREIGN KEY (faelligkeit_id) REFERENCES faelligkeiten(id) ON DELETE CASCADE,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE faelligkeit_vorlagen (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    kategorie TEXT NOT NULL DEFAULT 'sonstiges'
        CHECK (kategorie IN ('sicherheit', 'fahrzeug', 'ausruestung', 'versicherung', 'sonstiges')),
    typ TEXT NOT NULL DEFAULT 'festes_datum'
        CHECK (typ IN ('festes_datum', 'intervall', 'alter_anzeige')),
    intervall_einheit TEXT CHECK (intervall_einheit IS NULL OR intervall_einheit IN ('tage', 'monate', 'jahre')),
    intervall_wert INTEGER,
    intervall_rhythmus TEXT NOT NULL DEFAULT 'taggenau'
        CHECK (intervall_rhythmus IN ('taggenau', 'monatsende')),
    warnung_tage_vorher INTEGER NOT NULL DEFAULT 30,
    sicherheitsrelevant INTEGER NOT NULL DEFAULT 0,
    quittierung_erforderlich INTEGER NOT NULL DEFAULT 0,
    notizen TEXT,
    hinweis TEXT,
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
, mandant_id TEXT NOT NULL DEFAULT 'mandant_bestand');

CREATE TABLE booking_import_pending (
    id TEXT PRIMARY KEY,
    status TEXT NOT NULL DEFAULT 'pending',
    quelle TEXT NOT NULL,
    betreff TEXT,
    absender TEXT,
    empfangen_am TEXT NOT NULL DEFAULT (datetime('now')),
    inhalt_text TEXT,
    message_id TEXT,
    parsed_fields_json TEXT,
    vorgeschlagener_urlaub_id TEXT,
    r2_object_key TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')), mandant_id TEXT NOT NULL DEFAULT 'mandant_bestand',
    FOREIGN KEY (vorgeschlagener_urlaub_id) REFERENCES urlaube(id) ON DELETE SET NULL
);

CREATE TABLE urlaub_campingplatz_emails (
    id TEXT PRIMARY KEY,
    stay_id TEXT NOT NULL,
    email_typ TEXT NOT NULL DEFAULT 'sonstiges',
    betreff TEXT,
    absender TEXT,
    empfangen_am TEXT,
    gmail_suchlink TEXT,
    inhalt_text TEXT,
    r2_object_key TEXT,
    import_pending_id TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')), mandant_id TEXT NOT NULL DEFAULT 'mandant_bestand',
    FOREIGN KEY (stay_id) REFERENCES urlaub_campingplaetze(id) ON DELETE CASCADE,
    FOREIGN KEY (import_pending_id) REFERENCES booking_import_pending(id) ON DELETE SET NULL
);

CREATE TABLE smart_vorschlaege (
    id TEXT PRIMARY KEY,
    kind TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    titel TEXT NOT NULL,
    begruendung TEXT,
    payload_json TEXT NOT NULL DEFAULT '{}',
    kontext_typ TEXT,
    kontext_id TEXT,
    quelle TEXT NOT NULL DEFAULT 'regel',
    fingerprint TEXT NOT NULL,
    snoozed_until TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
, mandant_id TEXT NOT NULL DEFAULT 'mandant_bestand');

CREATE TABLE ausruestung_alternativgruppen (
    id TEXT PRIMARY KEY,
    titel TEXT,
    genau_eines INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
, mandant_id TEXT NOT NULL DEFAULT 'mandant_bestand');

CREATE TABLE ausruestung_alternativgruppe_items (
    gruppe_id TEXT NOT NULL,
    gegenstand_id TEXT NOT NULL, option_index INTEGER NOT NULL DEFAULT 0, mandant_id TEXT NOT NULL DEFAULT 'mandant_bestand',
    PRIMARY KEY (gruppe_id, gegenstand_id),
    FOREIGN KEY (gruppe_id) REFERENCES ausruestung_alternativgruppen(id) ON DELETE CASCADE,
    FOREIGN KEY (gegenstand_id) REFERENCES ausruestungsgegenstaende(id) ON DELETE CASCADE
);

CREATE TABLE ai_call_cache (
    cache_key TEXT PRIMARY KEY,
    payload_json TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE packliste_xor_ignoriert (
    packliste_id TEXT NOT NULL,
    gruppe_id TEXT NOT NULL,
    ignoriert_am TEXT NOT NULL DEFAULT (datetime('now')), mandant_id TEXT NOT NULL DEFAULT 'mandant_bestand',
    PRIMARY KEY (packliste_id, gruppe_id),
    FOREIGN KEY (packliste_id) REFERENCES packlisten(id) ON DELETE CASCADE,
    FOREIGN KEY (gruppe_id) REFERENCES ausruestung_alternativgruppen(id) ON DELETE CASCADE
);

CREATE TABLE "verbrauch_messungen" (
    id TEXT PRIMARY KEY,
    typ TEXT NOT NULL DEFAULT 'gas',
    urlaub_id TEXT,
    equipment_id TEXT,
    transport_id TEXT,
    messdatum_start TEXT,
    messdatum_ende TEXT,
    wert_start REAL,
    wert_ende REAL,
    einheit TEXT NOT NULL DEFAULT 'kg',
    verbrauch_gesamt REAL,
    verbrauch_pro_tag REAL,
    notizen TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')), mandant_id TEXT NOT NULL DEFAULT 'mandant_bestand',
    FOREIGN KEY (urlaub_id) REFERENCES urlaube(id) ON DELETE SET NULL,
    FOREIGN KEY (equipment_id) REFERENCES ausruestungsgegenstaende(id) ON DELETE SET NULL,
    FOREIGN KEY (transport_id) REFERENCES transportmittel(id) ON DELETE SET NULL
);

CREATE TABLE verbrauch_ereignisse (
    id TEXT PRIMARY KEY,
    messung_id TEXT NOT NULL,
    typ TEXT NOT NULL DEFAULT 'auffuellung'
        CHECK (typ IN ('auffuellung')),
    datum TEXT,
    menge REAL NOT NULL,
    notizen TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')), mandant_id TEXT NOT NULL DEFAULT 'mandant_bestand',
    FOREIGN KEY (messung_id) REFERENCES verbrauch_messungen(id) ON DELETE CASCADE
);

CREATE TABLE verbrauch_medien_ausruestung (
    medium_id TEXT NOT NULL,
    equipment_id TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')), mandant_id TEXT NOT NULL DEFAULT 'mandant_bestand',
    PRIMARY KEY (medium_id, equipment_id),
    FOREIGN KEY (medium_id) REFERENCES verbrauch_medien(id) ON DELETE CASCADE,
    FOREIGN KEY (equipment_id) REFERENCES ausruestungsgegenstaende(id) ON DELETE CASCADE
);

CREATE TABLE urlaub_transportmittel (
    urlaub_id TEXT NOT NULL,
    transport_id TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')), mandant_id TEXT NOT NULL DEFAULT 'mandant_bestand',
    PRIMARY KEY (urlaub_id, transport_id),
    FOREIGN KEY (urlaub_id) REFERENCES urlaube(id) ON DELETE CASCADE,
    FOREIGN KEY (transport_id) REFERENCES transportmittel(id) ON DELETE CASCADE
);

CREATE TABLE wohnwagen_katalog (
  id TEXT PRIMARY KEY,
  hersteller TEXT NOT NULL,
  modell TEXT NOT NULL,
  baujahr_von INTEGER,
  baujahr_bis INTEGER,
  laenge_m REAL NOT NULL,
  breite_m REAL NOT NULL,
  grundriss_json TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
, source_url TEXT, grundriss_bild_url TEXT, r2_object_key TEXT, content_type TEXT, refreshed_at TEXT, notes TEXT, laenge_gesamt_m REAL, laenge_aufbau_m REAL, deichsel_im_bild INTEGER, mass_hinweis TEXT);

CREATE TABLE feedback_submissions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  github_issue_number INTEGER NOT NULL,
  title TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('bug', 'enhancement')),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
, description TEXT, known_status TEXT);

CREATE TABLE login_attempts (
  key TEXT PRIMARY KEY,
  fail_count INTEGER NOT NULL DEFAULT 0,
  window_start INTEGER NOT NULL,
  locked_until INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE ausruestung_importe (
  id TEXT PRIMARY KEY,
  quelle TEXT,
  anzahl_neu INTEGER NOT NULL DEFAULT 0,
  anzahl_aktualisiert INTEGER NOT NULL DEFAULT 0,
  undo_json TEXT NOT NULL,
  created_by TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  rueckgaengig_am TEXT
, mandant_id TEXT NOT NULL DEFAULT 'mandant_bestand');

CREATE TABLE api_nutzung (
  mandant_id TEXT,
  anbieter TEXT NOT NULL,
  modul TEXT NOT NULL,
  monat TEXT NOT NULL,
  aufrufe INTEGER NOT NULL DEFAULT 0,
  tokens_ein INTEGER NOT NULL DEFAULT 0,
  tokens_aus INTEGER NOT NULL DEFAULT 0,
  kosten_mikro_usd INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE mandanten (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  zeitzone TEXT NOT NULL DEFAULT 'Europe/Berlin',
  waehrung TEXT NOT NULL DEFAULT 'EUR',
  sprache TEXT NOT NULL DEFAULT 'de',
  lizenz TEXT,
  lizenz_bis TEXT,
  status TEXT NOT NULL DEFAULT 'aktiv' CHECK (status IN ('aktiv', 'gesperrt', 'loeschung_angefordert')),
  erstellt_am TEXT NOT NULL DEFAULT (datetime('now')),
  geloescht_am TEXT
, buchungsmail_token TEXT, loeschen_ab TEXT, zuletzt_aktiv TEXT, speicher_bytes INTEGER, speicher_dateien INTEGER, speicher_stand TEXT, onboarding_erledigt_am TEXT);

CREATE TABLE mandant_mitglieder (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  mandant_id TEXT NOT NULL REFERENCES mandanten(id) ON DELETE CASCADE,
  rolle TEXT NOT NULL CHECK (rolle IN ('guest', 'member', 'admin', 'owner')),
  mitreisender_id TEXT REFERENCES mitreisende(id) ON DELETE SET NULL,
  erstellt_am TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (user_id, mandant_id)
);

CREATE TABLE "verbrauch_medien" (
    id TEXT PRIMARY KEY,
    mandant_id TEXT NOT NULL DEFAULT 'mandant_bestand',
    schluessel TEXT NOT NULL,
    name TEXT NOT NULL,
    einheit TEXT NOT NULL DEFAULT 'kg',
    messmodus TEXT NOT NULL DEFAULT 'abnahme'
        CHECK (messmodus IN ('abnahme', 'zunahme')),
    label_wert_start TEXT NOT NULL DEFAULT 'Anfang',
    label_wert_ende TEXT NOT NULL DEFAULT 'Ende',
    ist_aktiv INTEGER NOT NULL DEFAULT 1,
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    dichte_kg_pro_l REAL,
    leergewicht_kg REAL,
    UNIQUE (mandant_id, schluessel)
);

CREATE TABLE hauptkategorien (
    id TEXT PRIMARY KEY,
    titel TEXT NOT NULL,
    reihenfolge INTEGER,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    pauschalgewicht REAL,
    pauschal_pro_person INTEGER DEFAULT 0,
    pauschal_transport_id TEXT REFERENCES transportmittel(id) ON DELETE SET NULL,
    mandant_id TEXT NOT NULL DEFAULT 'mandant_bestand', katalog_id TEXT,
    UNIQUE (mandant_id, titel)
);

CREATE TABLE "packlisten_vorlagen" (
    id TEXT PRIMARY KEY,
    titel TEXT NOT NULL,
    beschreibung TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    mandant_id TEXT NOT NULL DEFAULT 'mandant_bestand',
    UNIQUE (mandant_id, titel)
);

CREATE TABLE "app_einstellungen" (
  mandant_id TEXT NOT NULL DEFAULT 'mandant_bestand',
  schluessel TEXT NOT NULL,
  wert TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (mandant_id, schluessel)
);

CREATE TABLE "attention_snooze" (
  mandant_id TEXT NOT NULL DEFAULT 'mandant_bestand',
  item_key TEXT NOT NULL,
  snoozed_until TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (mandant_id, item_key)
);

CREATE TABLE "integration_calendar_token" (
  mandant_id TEXT NOT NULL DEFAULT 'mandant_bestand' PRIMARY KEY,
  token_id TEXT NOT NULL,
  token_value TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (token_id) REFERENCES integration_tokens(id)
);

CREATE TABLE "integration_ical_cache" (
  mandant_id TEXT NOT NULL DEFAULT 'mandant_bestand',
  feed_key TEXT NOT NULL,
  body TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (mandant_id, feed_key)
);

CREATE TABLE "packing_pattern_snapshot" (
    mandant_id TEXT NOT NULL DEFAULT 'mandant_bestand',
    id TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    computed_at TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (mandant_id, id)
);

CREATE TABLE tageslauf_stand (
  mandant_id TEXT PRIMARY KEY REFERENCES mandanten(id) ON DELETE CASCADE,
  datum TEXT NOT NULL,
  aktualisiert_am TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE betrieb_protokoll (
  id TEXT PRIMARY KEY,
  zeit TEXT NOT NULL DEFAULT (datetime('now')),
  user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  user_email TEXT,
  aktion TEXT NOT NULL,
  mandant_id TEXT,
  details TEXT
);

CREATE TABLE mandant_module (
  mandant_id TEXT NOT NULL,
  modul TEXT NOT NULL,
  aktiv INTEGER NOT NULL DEFAULT 0,
  gesperrt INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (mandant_id, modul)
);

CREATE TABLE api_kontingente (
  mandant_id TEXT NOT NULL,
  modul TEXT NOT NULL,
  monat_limit_aufrufe INTEGER,
  monat_limit_kosten_mikro_usd INTEGER,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (mandant_id, modul)
);

CREATE INDEX idx_kategorien_hauptkategorie_id ON kategorien(hauptkategorie_id);

CREATE INDEX idx_ausruestungsgegenstaende_kategorie_id ON ausruestungsgegenstaende(kategorie_id);

CREATE INDEX idx_ausruestungsgegenstaende_transport_id ON ausruestungsgegenstaende(transport_id);

CREATE INDEX idx_ausruestungsgegenstaende_links_gegenstand_id ON ausruestungsgegenstaende_links(gegenstand_id);

CREATE INDEX idx_mitreisende_user_id ON mitreisende(user_id);

CREATE INDEX idx_urlaub_mitreisende_urlaub_id ON urlaub_mitreisende(urlaub_id);

CREATE INDEX idx_urlaub_mitreisende_mitreisender_id ON urlaub_mitreisende(mitreisender_id);

CREATE INDEX idx_packlisten_urlaub_id ON packlisten(urlaub_id);

CREATE INDEX idx_packlisten_eintraege_packliste_id ON packlisten_eintraege(packliste_id);

CREATE INDEX idx_packlisten_eintraege_gegenstand_id ON packlisten_eintraege(gegenstand_id);

CREATE INDEX idx_packlisten_eintrag_mitreisende_packlisten_eintrag_id ON packlisten_eintrag_mitreisende(packlisten_eintrag_id);

CREATE INDEX idx_packlisten_eintrag_mitreisende_mitreisender_id ON packlisten_eintrag_mitreisende(mitreisender_id);

CREATE INDEX idx_vorlagen_eintraege_vorlage_id ON vorlagen_eintraege(vorlage_id);

CREATE INDEX idx_vorlagen_eintraege_gegenstand_id ON vorlagen_eintraege(gegenstand_id);

CREATE INDEX idx_packlisten_eintraege_transport_id ON packlisten_eintraege(transport_id);

CREATE INDEX idx_ausruestungsgegenstaende_mitreisenden_typ ON ausruestungsgegenstaende(mitreisenden_typ);

CREATE INDEX idx_ausruestungsgegenstaende_standard_mitreisende_gegenstand_id ON ausruestungsgegenstaende_standard_mitreisende(gegenstand_id);

CREATE INDEX idx_ausruestungsgegenstaende_standard_mitreisende_mitreisender_id ON ausruestungsgegenstaende_standard_mitreisende(mitreisender_id);

CREATE INDEX idx_packlisten_eintrag_mitreisende_gepackt ON packlisten_eintrag_mitreisende(gepackt);

CREATE INDEX idx_tags_titel ON tags(titel);

CREATE INDEX idx_ausruestungsgegenstaende_tags_gegenstand ON ausruestungsgegenstaende_tags(gegenstand_id);

CREATE INDEX idx_ausruestungsgegenstaende_tags_tag ON ausruestungsgegenstaende_tags(tag_id);

CREATE INDEX idx_ausruestungsgegenstaende_is_standard ON ausruestungsgegenstaende(is_standard);

CREATE INDEX idx_transportmittel_festgewicht_manuell_transport_id ON transportmittel_festgewicht_manuell(transport_id);

CREATE INDEX idx_packlisten_eintraege_temporaer_packliste_id ON packlisten_eintraege_temporaer(packliste_id);

CREATE INDEX idx_pem_temporaer_eintrag ON packlisten_eintrag_mitreisende_temporaer(packlisten_eintrag_id);

CREATE INDEX idx_pem_temporaer_mitreisender ON packlisten_eintrag_mitreisende_temporaer(mitreisender_id);

CREATE INDEX idx_campingplaetze_is_archived ON campingplaetze(is_archived);

CREATE INDEX idx_campingplaetze_ort ON campingplaetze(ort);

CREATE INDEX idx_campingplaetze_land ON campingplaetze(land);

CREATE INDEX idx_campingplatz_routen_cache_user ON campingplatz_routen_cache(user_id);

CREATE INDEX idx_campingplatz_routen_cache_campingplatz ON campingplatz_routen_cache(campingplatz_id);

CREATE INDEX idx_tags_tag_kategorie_id ON tags(tag_kategorie_id);

CREATE INDEX idx_checklisten_kategorien_checklist_id ON checklisten_kategorien(checklist_id);

CREATE INDEX idx_checklisten_eintraege_checklist_id ON checklisten_eintraege(checklist_id);

CREATE INDEX idx_checklisten_eintraege_kategorie_id ON checklisten_eintraege(kategorie_id);

CREATE INDEX idx_campingplatz_fotos_campingplatz_id
  ON campingplatz_fotos(campingplatz_id);

CREATE INDEX idx_campingplatz_fotos_cover
  ON campingplatz_fotos(campingplatz_id, is_cover);

CREATE INDEX idx_integration_tokens_hash ON integration_tokens(token_hash);

CREATE INDEX idx_integration_webhook_deliveries_webhook ON integration_webhook_deliveries(webhook_id);

CREATE INDEX idx_urlaub_campingplaetze_urlaub_id ON urlaub_campingplaetze(urlaub_id);

CREATE INDEX idx_urlaub_campingplaetze_campingplatz_id ON urlaub_campingplaetze(campingplatz_id);

CREATE INDEX idx_campingplatz_segment_routen_cache_from ON campingplatz_segment_routen_cache(from_campingplatz_id);

CREATE INDEX idx_campingplatz_segment_routen_cache_to ON campingplatz_segment_routen_cache(to_campingplatz_id);

CREATE INDEX idx_users_email ON users(email);

CREATE INDEX idx_users_mitreisender_id ON users(mitreisender_id);

CREATE INDEX idx_einladungen_token ON einladungen(token);

CREATE INDEX idx_einladungen_mitreisender_id ON einladungen(mitreisender_id);

CREATE INDEX idx_peg_eintrag ON packlisten_eintrag_gruppen(packlisten_eintrag_id);

CREATE INDEX idx_peg_gruppe ON packlisten_eintrag_gruppen(gruppe_id);

CREATE INDEX idx_pegt_eintrag ON packlisten_eintrag_gruppen_temporaer(packlisten_eintrag_id);

CREATE INDEX idx_pegt_gruppe ON packlisten_eintrag_gruppen_temporaer(gruppe_id);

CREATE INDEX idx_rastplaetze_is_archived ON rastplaetze(is_archived);

CREATE INDEX idx_rastplaetze_bewertung ON rastplaetze(bewertung);

CREATE INDEX idx_rastplaetze_kategorie ON rastplaetze(kategorie);

CREATE INDEX idx_rastplaetze_land ON rastplaetze(land);

CREATE INDEX idx_rastplaetze_coords ON rastplaetze(lat, lng);

CREATE INDEX idx_push_subscriptions_user_id ON push_subscriptions(user_id);

CREATE INDEX idx_optimierungen_status ON optimierungen(status);

CREATE INDEX idx_optimierungen_links_optimierung_id
  ON optimierungen_links(optimierung_id);

CREATE INDEX idx_optimierungen_fotos_optimierung_id
  ON optimierungen_fotos(optimierung_id);

CREATE INDEX idx_faelligkeiten_naechste ON faelligkeiten(naechste_faelligkeit);

CREATE INDEX idx_faelligkeiten_equipment ON faelligkeiten(equipment_id);

CREATE INDEX idx_faelligkeiten_transport ON faelligkeiten(transport_id);

CREATE INDEX idx_faelligkeiten_archived ON faelligkeiten(is_archived);

CREATE INDEX idx_faelligkeiten_historie_faelligkeit ON faelligkeiten_historie(faelligkeit_id, datum);

CREATE INDEX idx_faelligkeit_vorlagen_sort ON faelligkeit_vorlagen(sort_order, name);

CREATE INDEX idx_booking_import_pending_status ON booking_import_pending(status);

CREATE INDEX idx_urlaub_campingplatz_emails_stay ON urlaub_campingplatz_emails(stay_id);

CREATE INDEX idx_smart_vorschlaege_status ON smart_vorschlaege(status);

CREATE INDEX idx_smart_vorschlaege_kontext
    ON smart_vorschlaege(kontext_typ, kontext_id);

CREATE INDEX idx_altgruppe_items_gegenstand
    ON ausruestung_alternativgruppe_items(gegenstand_id);

CREATE INDEX idx_packliste_xor_ignoriert_gruppe
    ON packliste_xor_ignoriert(gruppe_id);

CREATE INDEX idx_ausruestungsgegenstaende_anschaffungsdatum
    ON ausruestungsgegenstaende(anschaffungsdatum);

CREATE INDEX idx_ausruestungsgegenstaende_ausgemustert_am
    ON ausruestungsgegenstaende(ausgemustert_am);

CREATE INDEX idx_ausruestungsgegenstaende_ersetzt_durch
    ON ausruestungsgegenstaende(ersetzt_durch_id);

CREATE INDEX idx_verbrauch_urlaub ON verbrauch_messungen(urlaub_id);

CREATE INDEX idx_verbrauch_typ ON verbrauch_messungen(typ);

CREATE INDEX idx_verbrauch_ereignisse_messung
    ON verbrauch_ereignisse(messung_id, datum, created_at);

CREATE INDEX idx_verbrauch_medien_ausruestung_equipment
  ON verbrauch_medien_ausruestung(equipment_id);

CREATE INDEX idx_verbrauch_typ_messdatum_ende
  ON verbrauch_messungen(typ, messdatum_ende);

CREATE INDEX idx_transportmittel_traeger ON transportmittel(traeger_transport_id);

CREATE INDEX idx_transportmittel_fahrzeugtyp ON transportmittel(fahrzeugtyp);

CREATE INDEX idx_urlaub_transportmittel_urlaub ON urlaub_transportmittel(urlaub_id);

CREATE INDEX idx_urlaub_transportmittel_transport ON urlaub_transportmittel(transport_id);

CREATE INDEX idx_urlaub_mitreisende_transport ON urlaub_mitreisende(transport_id);

CREATE INDEX idx_transportmittel_gruppe ON transportmittel(gruppe_id);

CREATE INDEX idx_transportmittel_urlaub_standard ON transportmittel(urlaub_standard);

CREATE INDEX idx_wohnwagen_katalog_lookup
  ON wohnwagen_katalog (hersteller, modell);

CREATE INDEX idx_feedback_submissions_user_id
  ON feedback_submissions (user_id);

CREATE INDEX idx_feedback_submissions_created_at
  ON feedback_submissions (created_at);

CREATE INDEX idx_ausruestung_importe_created_at
  ON ausruestung_importe (created_at DESC);

CREATE UNIQUE INDEX idx_api_nutzung_schluessel
  ON api_nutzung (COALESCE(mandant_id, ''), anbieter, modul, monat);

CREATE INDEX idx_api_nutzung_monat ON api_nutzung (monat DESC);

CREATE INDEX idx_mandant_mitglieder_mandant ON mandant_mitglieder (mandant_id);

CREATE UNIQUE INDEX idx_mandant_mitglieder_mitreisender
  ON mandant_mitglieder (mandant_id, mitreisender_id) WHERE mitreisender_id IS NOT NULL;

CREATE INDEX idx_urlaube_mandant ON urlaube (mandant_id);

CREATE INDEX idx_mitreisende_mandant ON mitreisende (mandant_id);

CREATE INDEX idx_mitreisenden_gruppe_mandant ON mitreisenden_gruppe (mandant_id);

CREATE INDEX idx_transportmittel_mandant ON transportmittel (mandant_id);

CREATE INDEX idx_kategorien_mandant ON kategorien (mandant_id);

CREATE INDEX idx_tags_mandant ON tags (mandant_id);

CREATE INDEX idx_tag_kategorien_mandant ON tag_kategorien (mandant_id);

CREATE INDEX idx_ausruestungsgegenstaende_mandant ON ausruestungsgegenstaende (mandant_id);

CREATE INDEX idx_ausruestung_alternativgruppen_mandant ON ausruestung_alternativgruppen (mandant_id);

CREATE INDEX idx_ausruestung_importe_mandant ON ausruestung_importe (mandant_id);

CREATE INDEX idx_campingplaetze_mandant ON campingplaetze (mandant_id);

CREATE INDEX idx_rastplaetze_mandant ON rastplaetze (mandant_id);

CREATE INDEX idx_checklisten_mandant ON checklisten (mandant_id);

CREATE INDEX idx_faelligkeiten_mandant ON faelligkeiten (mandant_id);

CREATE INDEX idx_faelligkeit_vorlagen_mandant ON faelligkeit_vorlagen (mandant_id);

CREATE INDEX idx_optimierungen_mandant ON optimierungen (mandant_id);

CREATE INDEX idx_verbrauch_messungen_mandant ON verbrauch_messungen (mandant_id);

CREATE INDEX idx_smart_vorschlaege_mandant ON smart_vorschlaege (mandant_id);

CREATE INDEX idx_booking_import_pending_mandant ON booking_import_pending (mandant_id);

CREATE INDEX idx_einladungen_mandant ON einladungen (mandant_id);

CREATE INDEX idx_integration_tokens_mandant ON integration_tokens (mandant_id);

CREATE INDEX idx_integration_webhooks_mandant ON integration_webhooks (mandant_id);

CREATE INDEX idx_verbrauch_medien_aktiv_sort
    ON verbrauch_medien (mandant_id, ist_aktiv, sort_order, name);

CREATE INDEX idx_verbrauch_messungen_mandant_typ
    ON verbrauch_messungen (mandant_id, typ, messdatum_ende);

CREATE INDEX idx_hauptkategorien_mandant ON hauptkategorien (mandant_id);

CREATE INDEX idx_packlisten_vorlagen_mandant ON packlisten_vorlagen (mandant_id);

CREATE UNIQUE INDEX idx_smart_vorschlaege_fingerprint
    ON smart_vorschlaege (mandant_id, kind, fingerprint);

CREATE UNIQUE INDEX idx_mandanten_buchungsmail_token
  ON mandanten (buchungsmail_token) WHERE buchungsmail_token IS NOT NULL;

CREATE INDEX idx_betrieb_protokoll_zeit ON betrieb_protokoll (zeit DESC);

CREATE INDEX idx_ausruestungsgegenstaende_katalog ON ausruestungsgegenstaende(mandant_id, katalog_artikel_id);

CREATE TRIGGER update_transportmittel_timestamp AFTER UPDATE ON transportmittel
BEGIN
    UPDATE transportmittel SET updated_at = datetime('now') WHERE id = NEW.id;
END;

CREATE TRIGGER update_ausruestungsgegenstaende_timestamp AFTER UPDATE ON ausruestungsgegenstaende
BEGIN
    UPDATE ausruestungsgegenstaende SET updated_at = datetime('now') WHERE id = NEW.id;
END;

CREATE TRIGGER update_mitreisende_timestamp AFTER UPDATE ON mitreisende
BEGIN
    UPDATE mitreisende SET updated_at = datetime('now') WHERE id = NEW.id;
END;

CREATE TRIGGER update_urlaube_timestamp AFTER UPDATE ON urlaube
BEGIN
    UPDATE urlaube SET updated_at = datetime('now') WHERE id = NEW.id;
END;

CREATE TRIGGER update_packlisten_timestamp AFTER UPDATE ON packlisten
BEGIN
    UPDATE packlisten SET updated_at = datetime('now') WHERE id = NEW.id;
END;

CREATE TRIGGER update_packlisten_eintraege_timestamp AFTER UPDATE ON packlisten_eintraege
BEGIN
    UPDATE packlisten_eintraege SET updated_at = datetime('now') WHERE id = NEW.id;
END;

CREATE TRIGGER update_checklisten_timestamp AFTER UPDATE ON checklisten BEGIN UPDATE checklisten SET updated_at = datetime('now') WHERE id = NEW.id; END;

CREATE TRIGGER update_checklisten_kategorien_timestamp AFTER UPDATE ON checklisten_kategorien BEGIN UPDATE checklisten_kategorien SET updated_at = datetime('now') WHERE id = NEW.id; END;

CREATE TRIGGER update_checklisten_eintraege_timestamp AFTER UPDATE ON checklisten_eintraege BEGIN UPDATE checklisten_eintraege SET updated_at = datetime('now') WHERE id = NEW.id; END;

CREATE TRIGGER update_optimierungen_timestamp
AFTER UPDATE ON optimierungen
BEGIN
  UPDATE optimierungen SET updated_at = datetime('now') WHERE id = NEW.id;
END;

CREATE TRIGGER update_faelligkeiten_timestamp
AFTER UPDATE ON faelligkeiten
BEGIN
  UPDATE faelligkeiten SET updated_at = datetime('now') WHERE id = NEW.id;
END;

CREATE TRIGGER update_faelligkeit_vorlagen_timestamp
AFTER UPDATE ON faelligkeit_vorlagen
BEGIN
  UPDATE faelligkeit_vorlagen SET updated_at = datetime('now') WHERE id = NEW.id;
END;

CREATE TRIGGER update_verbrauch_medien_timestamp
AFTER UPDATE ON verbrauch_medien
BEGIN
  UPDATE verbrauch_medien SET updated_at = datetime('now') WHERE id = NEW.id;
END;

CREATE TRIGGER update_hauptkategorien_timestamp
AFTER UPDATE ON hauptkategorien
BEGIN
  UPDATE hauptkategorien SET updated_at = datetime('now') WHERE id = NEW.id;
END;

CREATE TRIGGER update_kategorien_timestamp
AFTER UPDATE ON kategorien
BEGIN
  UPDATE kategorien SET updated_at = datetime('now') WHERE id = NEW.id;
END;

CREATE TRIGGER update_packlisten_vorlagen_timestamp
AFTER UPDATE ON packlisten_vorlagen
BEGIN
  UPDATE packlisten_vorlagen SET updated_at = datetime('now') WHERE id = NEW.id;
END;

-- Startdaten (0083, 0096; Onboarding gilt wie in 0097 als erledigt)
INSERT INTO mandanten (id, name, onboarding_erledigt_am) VALUES ('mandant_bestand', 'Mein Team', datetime('now'));
INSERT INTO mandant_module (mandant_id, modul, aktiv) VALUES
  ('mandant_bestand', 'rastplaetze', 1),
  ('mandant_bestand', 'sonnen_ausrichtung', 1),
  ('mandant_bestand', 'checklisten', 1),
  ('mandant_bestand', 'wartung', 1),
  ('mandant_bestand', 'verbrauch', 1),
  ('mandant_bestand', 'optimierungen', 1),
  ('mandant_bestand', 'vorschlaege', 1),
  ('mandant_bestand', 'buchungsimport', 1),
  ('mandant_bestand', 'ki_recherche', 1),
  ('mandant_bestand', 'google_dienste', 1);

-- Migrationen, die dieses Schema bereits enthält (Wrangler wendet sie danach nicht mehr an)
INSERT INTO d1_migrations (name) VALUES
  ('0001_initial.sql'),
  ('0002_transport_mitreisenden.sql'),
  ('0002_transport_mitreisenden_v2.sql'),
  ('0003_anzahl_per_mitreisender.sql'),
  ('0004_erst_abreisetag_gepackt.sql'),
  ('0005_mitreisende_farbe.sql'),
  ('0006_transportmittel_festgewicht.sql'),
  ('0007_add_pauschalgewicht.sql'),
  ('0008_auth_system.sql'),
  ('0009_einladungen_admin.sql'),
  ('0010_mitreisender_transport.sql'),
  ('0011_must_change_password.sql'),
  ('0012_temporary_packlist_entries.sql'),
  ('0013_campingplaetze_and_routes.sql'),
  ('0014_campingplaetze_photo.sql'),
  ('0015_urlaub_campingplaetze_sort_index.sql'),
  ('0016_packliste_default_ansicht.sql'),
  ('0017_tag_kategorien.sql'),
  ('0018_checklisten.sql'),
  ('0019_campingplatz_fotos.sql'),
  ('0020_mengenregel.sql'),
  ('0021_campingplaetze_wunschliste_top.sql'),
  ('0022_transportmittel_icon.sql'),
  ('0023_transportmittel_icon_data.sql'),
  ('0024_integrations.sql'),
  ('0025_urlaub_campingplaetze_dauer.sql'),
  ('0026_mitreisende_spalten.sql'),
  ('0026_mitreisenden_gruppen_rollen.sql'),
  ('0026_users_einladungen_rollen.sql'),
  ('0027_pauschal_gruppen.sql'),
  ('0028_packliste_gewicht_override.sql'),
  ('0029_person_gewicht_override.sql'),
  ('0030_rastplaetze.sql'),
  ('0031_push_subscriptions.sql'),
  ('0032_user_push_preferences.sql'),
  ('0033_user_reise_gps_mode.sql'),
  ('0034_route_polyline_cache.sql'),
  ('0035_optimierungen.sql'),
  ('0036_optimierungen_links_fotos.sql'),
  ('0037_optimierungen_faelligkeit.sql'),
  ('0038_optimierungen_faelligkeit_bezug.sql'),
  ('0039_optimierungen_push_reminders.sql'),
  ('0040_faelligkeiten.sql'),
  ('0041_verbrauch_messungen.sql'),
  ('0042_push_wartung_faellig.sql'),
  ('0043_intervall_rhythmus.sql'),
  ('0044_initial_erledigung_am.sql'),
  ('0045_faelligkeit_typ_intervall.sql'),
  ('0046_faelligkeit_vorlagen.sql'),
  ('0047_push_due_sent.sql'),
  ('0048_heute_hub.sql'),
  ('0049_urlaub_campingplaetze_buchung.sql'),
  ('0050_booking_import.sql'),
  ('0051_campingplaetze_platzplan.sql'),
  ('0052_restzahlung_push.sql'),
  ('0053_buchung_abreise_extra_tag.sql'),
  ('0054_smart_features.sql'),
  ('0055_alternativgruppe_optionen.sql'),
  ('0056_campingplatz_daten_geprueft.sql'),
  ('0057_packliste_xor_ignoriert.sql'),
  ('0058_ausruestung_lebensdauer.sql'),
  ('0059_verbrauch_medien.sql'),
  ('0060_verbrauch_ereignisse.sql'),
  ('0061_verbrauch_dichte.sql'),
  ('0062_verbrauch_medien_ausruestung.sql'),
  ('0063_verbrauch_messdatum_index.sql'),
  ('0064_transportmittel_urlaub.sql'),
  ('0065_transportmittel_gruppe.sql'),
  ('0066_transportmittel_urlaub_standard.sql'),
  ('0067_stellplatz_sonnenausrichtung.sql'),
  ('0068_transportmittel_abmessungen.sql'),
  ('0069_wohnwagen_katalog_netz.sql'),
  ('0070_wohnwagen_massklarheit.sql'),
  ('0071_verbrauch_endstand_push.sql'),
  ('0072_integration_packing_counts.sql'),
  ('0073_feedback_submissions.sql'),
  ('0074_feedback_detail_and_push.sql'),
  ('0075_integration_ical_cache.sql'),
  ('0076_integration_calendar_token.sql'),
  ('0077_normalize_place_land_names.sql'),
  ('0078_login_attempts.sql'),
  ('0079_users_token_version.sql'),
  ('0080_ausruestung_importe.sql'),
  ('0081_api_nutzung.sql'),
  ('0082_app_einstellungen.sql'),
  ('0083_mandanten_datenmodell.sql'),
  ('0084_mandanten_rollen.sql'),
  ('0085_verbrauch_medien_je_team.sql'),
  ('0086_kategorien_vorlagen_titel_je_team.sql'),
  ('0087_einstellungen_snooze_je_team.sql'),
  ('0088_kalender_token_je_team.sql'),
  ('0089_vorschlaege_packmuster_je_team.sql'),
  ('0090_letztes_team.sql'),
  ('0091_tageslauf_stand.sql'),
  ('0092_buchungsmail_token.sql'),
  ('0093_betrieb_protokoll.sql'),
  ('0094_betrieb_inhaber_loeschung.sql'),
  ('0095_betrieb_uebersicht.sql'),
  ('0096_module_kontingente.sql'),
  ('0097_starter_katalog.sql'),
  ('0098_laender_iso_codes.sql');
