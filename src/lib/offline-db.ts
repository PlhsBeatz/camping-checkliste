/**
 * IndexedDB (Dexie) für Offline-Cache der D1-Daten.
 * Speichert: Urlaube, Ausrüstung, Kategorien, Tags, Mitreisende, Transportmittel (inkl. Urlaubsauswahl),
 * Packlisten-Einträge, Tools-Checklisten, Optimierungen, letzte GPS-Position, Tag-Kategorien, Pack-Status,
 * Campingplätze (+ Fotos), Routen, Profil-Heimat-Adresse, Rastplätze, Entweder-oder-Gruppen und Auth-Session.
 *
 * Außerdem: Sync-Queue für Mutationen, die bei Reconnect mit Last-Write-Wins gesendet werden.
 *
 * Je Nutzer und Team eine eigene Datenbank (`camping-<userId>-<mandantId>`, #351/#405; vor 2.0.0
 * `camping-<userId>`), damit auf einem Gerät keine fremden Daten sichtbar werden und die Outbox nie im
 * falschen Konto oder Team landet. Aktiv: `activateOfflineUser` (nach /api/auth/me bzw. Teamwechsel),
 * Aufräumen: `resetOfflineDataForLogout`.
 */

import Dexie, { type EntityTable, type Table } from 'dexie'
import type { ProtokollEintrag } from '@/lib/reise-protokoll'
import type { UserRole } from '@/lib/user-roles'
import type { PackStatusData } from '@/lib/db/pack-status'
import type {
  Vacation,
  EquipmentItem,
  Category,
  MainCategory,
  Tag,
  TagKategorie,
  Mitreisender,
  MitreisendenGruppe,
  Personentyp,
  TransportVehicle,
  PackingItem,
  ChecklisteMitStruktur,
  Campingplatz,
  CampingplatzFoto,
  CampingplatzRouteCacheEntry,
  CampingplatzSegmentRouteCacheEntry,
  Rastplatz,
  Optimierung,
  VacationCampingStay,
} from '@/lib/db/types'
import type { VerbrauchMessung, VerbrauchMedium } from '@/lib/db/verbrauch'
import type { Faelligkeit, FaelligkeitVorlage } from '@/lib/db/wartung'
import type { AttentionFeed } from './attention-feed'
import type { AlternativeGroup } from './packing-alternatives'

export interface CachedVacation extends Vacation {
  _cachedAt: number
  _updatedAt: number
}

export interface CachedEquipmentItem extends EquipmentItem {
  _cachedAt: number
  _updatedAt: number
}

export interface CachedCategory extends Category {
  _cachedAt: number
  _updatedAt: number
}

export interface CachedMainCategory extends MainCategory {
  _cachedAt: number
  _updatedAt: number
}

export interface CachedTag extends Tag {
  _cachedAt: number
  _updatedAt: number
}

export interface CachedTagKategorie extends TagKategorie {
  _cachedAt: number
  _updatedAt: number
}

export interface CachedMitreisendenGruppe extends MitreisendenGruppe {
  _cachedAt: number
  _updatedAt: number
}

export interface CachedMitreisender extends Mitreisender {
  _cachedAt: number
  _updatedAt: number
}

export interface CachedTransportVehicle extends TransportVehicle {
  _cachedAt: number
  _updatedAt: number
}

/** Urlaubs-Transportauswahl (eine Zeile pro Urlaub) */
export interface CachedVacationTransports {
  /** = vacationId */
  id: string
  transportIds: string[]
  mitreisendeSitz: Record<string, string | null>
  _cachedAt: number
  _updatedAt: number
}

export interface CachedPackingItem extends PackingItem {
  _vacationId: string
  _cachedAt: number
  _updatedAt: number
}

/**
 * Mitreisende eines konkreten Urlaubs werden zusätzlich pro Urlaub gecacht.
 * Compound-ID `${vacationId}|${mitreisenderId}`, damit Dexie pro Urlaub bereinigen kann.
 */
export interface CachedVacationMitreisender extends Mitreisender {
  /** `${vacationId}|${mitreisenderId}` */
  id_compound: string
  _vacationId: string
  _cachedAt: number
  _updatedAt: number
}

/**
 * Tools/Checklisten werden als verschachtelter Baum vom Server geliefert.
 * Wir cachen pro Checkliste einen Eintrag (key = id), inklusive Kategorien und Einträgen.
 */
export interface CachedChecklist extends ChecklisteMitStruktur {
  _cachedAt: number
  _updatedAt: number
}

/** Tools/Optimierungen inkl. eingebetteter Links / Foto-Zähler wie die API liefert */
export interface CachedOptimierung extends Optimierung {
  _cachedAt: number
  _updatedAt: number
}

export interface CachedFaelligkeit extends Faelligkeit {
  _cachedAt: number
  _updatedAt: number
}

export interface CachedVerbrauchMessung extends VerbrauchMessung {
  _cachedAt: number
  _updatedAt: number
}

export interface CachedVerbrauchMedium extends VerbrauchMedium {
  _cachedAt: number
  _updatedAt: number
}

export interface CachedFaelligkeitVorlage extends FaelligkeitVorlage {
  _cachedAt: number
  _updatedAt: number
}

export interface CachedAlternativeGroup extends AlternativeGroup {
  _cachedAt: number
  _updatedAt: number
}

export interface CachedAttentionFeed {
  id: 'current'
  feed: AttentionFeed
  _cachedAt: number
  _updatedAt: number
}

/** Cache für die letzte bekannte GPS-Position (Tools/Sonnen-Ausrichtung) */
export interface CachedLastPosition {
  /** Stabiler Schlüssel, aktuell immer 'last' (eine Position pro Gerät) */
  id: string
  lat: number
  lng: number
  _cachedAt: number
}

/** Pack-Status-Snapshot pro Urlaub */
export interface CachedPackStatus {
  /** vacation_id */
  id: string
  data: PackStatusData
  _cachedAt: number
  _updatedAt: number
}

/** Aufenthalte des laufenden/nächsten Urlaubs für die Rast-Erkennung ohne Netz (#215) */
export interface CachedReiseStays {
  /** vacation_id */
  id: string
  stays: VacationCampingStay[]
  _cachedAt: number
}

export interface CachedCampingplatz extends Campingplatz {
  _cachedAt: number
  _updatedAt: number
}

export interface CachedCampingplatzFoto extends CampingplatzFoto {
  _cachedAt: number
  _updatedAt: number
}

export interface CachedRastplatz extends Rastplatz {
  _cachedAt: number
  _updatedAt: number
}

/** Segment-Routen-Cache: Schlüssel `${fromId}|${toId}` */
export interface CachedSegmentRoute extends CampingplatzSegmentRouteCacheEntry {
  id: string
  _cachedAt: number
}

/** Routen-Cache: Schlüssel `${userId}|${campingplatzId}` */
export interface CachedRoute extends CampingplatzRouteCacheEntry {
  /** `${userId}|${campingplatzId}` */
  id: string
  _cachedAt: number
}

/** Profil-Heimat-Adresse (eine pro User-Session, key = 'me') */
export interface CachedHomeLocation {
  id: string
  heimat_adresse: string | null
  heimat_lat: number | null
  heimat_lng: number | null
  _cachedAt: number
  _updatedAt: number
}

/** Letzter bekannter Auth-User (eine Zeile, key = 'me') */
export interface CachedAuthUser {
  id: string
  user_id: string
  email: string
  role: UserRole
  mitreisender_id: string | null
  personentyp?: 'erwachsen' | 'kind' | null
  gruppe_id?: string | null
  permissions: string[]
  must_change_password?: boolean
  /** Wirksame Module des Teams (#255); fehlt in älteren Caches → alle als „an“ behandeln */
  module?: string[]
  _cachedAt: number
}

/** Einzelne Änderung in der Offline-Queue (Last-Write-Wins) */
export interface SyncQueueEntry {
  id?: number
  table: string
  action: 'put' | 'delete' | 'post' | 'patch'
  /** Logischer Schlüssel: meist Entitäts-ID; bei reorder/etc. eine zusammengesetzte Kennung */
  key: string
  /** Body / Payload für die Mutation (wird beim Send zu JSON serialisiert) */
  payload?: unknown
  /** Optional: zusätzliche Routen-Info (z. B. parent-IDs für nested-Endpoints) */
  context?: Record<string, string>
  timestamp: number
  /** Versuchszähler für Backoff */
  attempts?: number
  /** Letzte Fehlermeldung */
  lastError?: string
  /**
   * 'failed': Server hat abgelehnt (4xx) – wird nicht mehr automatisch gesendet, bis der
   * Nutzer „Erneut senden“ oder „Verwerfen“ wählt. Fehlt/'pending': normal ausstehend.
   * (Nicht indiziert → keine Dexie-Schemaänderung nötig.)
   */
  status?: 'pending' | 'failed'
  /** HTTP-Status der Ablehnung */
  httpStatus?: number
  /** Zeitpunkt der Ablehnung */
  failedAt?: number
}

export class OfflineDB extends Dexie {
  vacations!: EntityTable<CachedVacation, 'id'>
  equipment!: EntityTable<CachedEquipmentItem, 'id'>
  categories!: EntityTable<CachedCategory, 'id'>
  mainCategories!: EntityTable<CachedMainCategory, 'id'>
  tags!: EntityTable<CachedTag, 'id'>
  tagKategorien!: EntityTable<CachedTagKategorie, 'id'>
  mitreisende!: EntityTable<CachedMitreisender, 'id'>
  mitreisendenGruppen!: EntityTable<CachedMitreisendenGruppe, 'id'>
  vacationMitreisende!: EntityTable<CachedVacationMitreisender, 'id_compound'>
  transportVehicles!: EntityTable<CachedTransportVehicle, 'id'>
  vacationTransports!: EntityTable<CachedVacationTransports, 'id'>
  packingItems!: EntityTable<CachedPackingItem, 'id'>
  checklisten!: EntityTable<CachedChecklist, 'id'>
  optimierungen!: EntityTable<CachedOptimierung, 'id'>
  faelligkeiten!: EntityTable<CachedFaelligkeit, 'id'>
  verbrauchMessungen!: EntityTable<CachedVerbrauchMessung, 'id'>
  verbrauchMedien!: EntityTable<CachedVerbrauchMedium, 'id'>
  faelligkeitVorlagen!: EntityTable<CachedFaelligkeitVorlage, 'id'>
  lastPosition!: EntityTable<CachedLastPosition, 'id'>
  packStatus!: EntityTable<CachedPackStatus, 'id'>
  campingplaetze!: EntityTable<CachedCampingplatz, 'id'>
  campingplaetzeFotos!: EntityTable<CachedCampingplatzFoto, 'id'>
  rastplaetze!: EntityTable<CachedRastplatz, 'id'>
  routes!: EntityTable<CachedRoute, 'id'>
  homeLocation!: EntityTable<CachedHomeLocation, 'id'>
  segmentRoutes!: EntityTable<CachedSegmentRoute, 'id'>
  authUser!: EntityTable<CachedAuthUser, 'id'>
  attentionFeed!: EntityTable<CachedAttentionFeed, 'id'>
  reiseStays!: EntityTable<CachedReiseStays, 'id'>
  /** Reiseprotokoll der Rast-Erkennung – bleibt auf dem Gerät (#215) */
  reiseProtokoll!: Table<ProtokollEintrag, number>
  alternativeGroups!: EntityTable<CachedAlternativeGroup, 'id'>
  syncQueue!: EntityTable<SyncQueueEntry, 'id'>

  constructor(name: string) {
    super(name)
    this.version(1).stores({
      vacations: 'id, _cachedAt, _updatedAt',
      equipment: 'id, _cachedAt, _updatedAt',
      categories: 'id, _cachedAt, _updatedAt',
      mainCategories: 'id, _cachedAt, _updatedAt',
      tags: 'id, _cachedAt, _updatedAt',
      mitreisende: 'id, _cachedAt, _updatedAt',
      transportVehicles: 'id, _cachedAt, _updatedAt',
      packingItems: 'id, packliste_id, _vacationId, _cachedAt, _updatedAt',
      syncQueue: '++id, table, timestamp',
    })
    // Version 2: Tools (Checklisten + zuletzt bekannte Position)
    this.version(2).stores({
      vacations: 'id, _cachedAt, _updatedAt',
      equipment: 'id, _cachedAt, _updatedAt',
      categories: 'id, _cachedAt, _updatedAt',
      mainCategories: 'id, _cachedAt, _updatedAt',
      tags: 'id, _cachedAt, _updatedAt',
      mitreisende: 'id, _cachedAt, _updatedAt',
      transportVehicles: 'id, _cachedAt, _updatedAt',
      packingItems: 'id, packliste_id, _vacationId, _cachedAt, _updatedAt',
      checklisten: 'id, reihenfolge, _cachedAt, _updatedAt',
      lastPosition: 'id, _cachedAt',
      syncQueue: '++id, table, timestamp',
    })
    // Version 3: Auth, Tag-Kategorien, Mitreisende-pro-Urlaub, Pack-Status,
    // Campingplätze (+ Fotos), Routen, Heimat-Adresse
    this.version(3).stores({
      vacations: 'id, _cachedAt, _updatedAt',
      equipment: 'id, _cachedAt, _updatedAt',
      categories: 'id, _cachedAt, _updatedAt',
      mainCategories: 'id, _cachedAt, _updatedAt',
      tags: 'id, _cachedAt, _updatedAt',
      tagKategorien: 'id, reihenfolge, _cachedAt, _updatedAt',
      mitreisende: 'id, _cachedAt, _updatedAt',
      vacationMitreisende: 'id_compound, _vacationId, _cachedAt, _updatedAt',
      transportVehicles: 'id, _cachedAt, _updatedAt',
      packingItems: 'id, packliste_id, _vacationId, _cachedAt, _updatedAt',
      checklisten: 'id, reihenfolge, _cachedAt, _updatedAt',
      lastPosition: 'id, _cachedAt',
      packStatus: 'id, _cachedAt, _updatedAt',
      campingplaetze: 'id, _cachedAt, _updatedAt',
      campingplaetzeFotos: 'id, campingplatz_id, _cachedAt, _updatedAt',
      routes: 'id, _cachedAt',
      homeLocation: 'id, _cachedAt, _updatedAt',
      authUser: 'id, _cachedAt',
      syncQueue: '++id, table, timestamp, attempts',
    })
    // Version 4: Reisegruppen (mitreisenden_gruppe)
    this.version(4).stores({
      vacations: 'id, _cachedAt, _updatedAt',
      equipment: 'id, _cachedAt, _updatedAt',
      categories: 'id, _cachedAt, _updatedAt',
      mainCategories: 'id, _cachedAt, _updatedAt',
      tags: 'id, _cachedAt, _updatedAt',
      tagKategorien: 'id, reihenfolge, _cachedAt, _updatedAt',
      mitreisende: 'id, _cachedAt, _updatedAt',
      mitreisendenGruppen: 'id, sort_order, _cachedAt, _updatedAt',
      vacationMitreisende: 'id_compound, _vacationId, _cachedAt, _updatedAt',
      transportVehicles: 'id, _cachedAt, _updatedAt',
      packingItems: 'id, packliste_id, _vacationId, _cachedAt, _updatedAt',
      checklisten: 'id, reihenfolge, _cachedAt, _updatedAt',
      lastPosition: 'id, _cachedAt',
      packStatus: 'id, _cachedAt, _updatedAt',
      campingplaetze: 'id, _cachedAt, _updatedAt',
      campingplaetzeFotos: 'id, campingplatz_id, _cachedAt, _updatedAt',
      routes: 'id, _cachedAt',
      homeLocation: 'id, _cachedAt, _updatedAt',
      authUser: 'id, _cachedAt',
      syncQueue: '++id, table, timestamp, attempts',
    })
    // Version 5: Rastplätze
    this.version(5).stores({
      vacations: 'id, _cachedAt, _updatedAt',
      equipment: 'id, _cachedAt, _updatedAt',
      categories: 'id, _cachedAt, _updatedAt',
      mainCategories: 'id, _cachedAt, _updatedAt',
      tags: 'id, _cachedAt, _updatedAt',
      tagKategorien: 'id, reihenfolge, _cachedAt, _updatedAt',
      mitreisende: 'id, _cachedAt, _updatedAt',
      mitreisendenGruppen: 'id, sort_order, _cachedAt, _updatedAt',
      vacationMitreisende: 'id_compound, _vacationId, _cachedAt, _updatedAt',
      transportVehicles: 'id, _cachedAt, _updatedAt',
      packingItems: 'id, packliste_id, _vacationId, _cachedAt, _updatedAt',
      checklisten: 'id, reihenfolge, _cachedAt, _updatedAt',
      lastPosition: 'id, _cachedAt',
      packStatus: 'id, _cachedAt, _updatedAt',
      campingplaetze: 'id, _cachedAt, _updatedAt',
      campingplaetzeFotos: 'id, campingplatz_id, _cachedAt, _updatedAt',
      rastplaetze: 'id, bewertung, kategorie, _cachedAt, _updatedAt',
      routes: 'id, _cachedAt',
      homeLocation: 'id, _cachedAt, _updatedAt',
      authUser: 'id, _cachedAt',
      syncQueue: '++id, table, timestamp, attempts',
    })
    // Version 6: Segment-Routen (Campingplatz → Campingplatz)
    this.version(6).stores({
      vacations: 'id, _cachedAt, _updatedAt',
      equipment: 'id, _cachedAt, _updatedAt',
      categories: 'id, _cachedAt, _updatedAt',
      mainCategories: 'id, _cachedAt, _updatedAt',
      tags: 'id, _cachedAt, _updatedAt',
      tagKategorien: 'id, reihenfolge, _cachedAt, _updatedAt',
      mitreisende: 'id, _cachedAt, _updatedAt',
      mitreisendenGruppen: 'id, sort_order, _cachedAt, _updatedAt',
      vacationMitreisende: 'id_compound, _vacationId, _cachedAt, _updatedAt',
      transportVehicles: 'id, _cachedAt, _updatedAt',
      packingItems: 'id, packliste_id, _vacationId, _cachedAt, _updatedAt',
      checklisten: 'id, reihenfolge, _cachedAt, _updatedAt',
      lastPosition: 'id, _cachedAt',
      packStatus: 'id, _cachedAt, _updatedAt',
      campingplaetze: 'id, _cachedAt, _updatedAt',
      campingplaetzeFotos: 'id, campingplatz_id, _cachedAt, _updatedAt',
      rastplaetze: 'id, bewertung, kategorie, _cachedAt, _updatedAt',
      routes: 'id, _cachedAt',
      segmentRoutes: 'id, _cachedAt',
      homeLocation: 'id, _cachedAt, _updatedAt',
      authUser: 'id, _cachedAt',
      syncQueue: '++id, table, timestamp, attempts',
    })
    // Version 7: Tools/Optimierungen
    this.version(7).stores({
      vacations: 'id, _cachedAt, _updatedAt',
      equipment: 'id, _cachedAt, _updatedAt',
      categories: 'id, _cachedAt, _updatedAt',
      mainCategories: 'id, _cachedAt, _updatedAt',
      tags: 'id, _cachedAt, _updatedAt',
      tagKategorien: 'id, reihenfolge, _cachedAt, _updatedAt',
      mitreisende: 'id, _cachedAt, _updatedAt',
      mitreisendenGruppen: 'id, sort_order, _cachedAt, _updatedAt',
      vacationMitreisende: 'id_compound, _vacationId, _cachedAt, _updatedAt',
      transportVehicles: 'id, _cachedAt, _updatedAt',
      packingItems: 'id, packliste_id, _vacationId, _cachedAt, _updatedAt',
      checklisten: 'id, reihenfolge, _cachedAt, _updatedAt',
      optimierungen: 'id, status, reihenfolge, _cachedAt, _updatedAt',
      lastPosition: 'id, _cachedAt',
      packStatus: 'id, _cachedAt, _updatedAt',
      campingplaetze: 'id, _cachedAt, _updatedAt',
      campingplaetzeFotos: 'id, campingplatz_id, _cachedAt, _updatedAt',
      rastplaetze: 'id, bewertung, kategorie, _cachedAt, _updatedAt',
      routes: 'id, _cachedAt',
      segmentRoutes: 'id, _cachedAt',
      homeLocation: 'id, _cachedAt, _updatedAt',
      authUser: 'id, _cachedAt',
      syncQueue: '++id, table, timestamp, attempts',
    })
    // Version 8: Wartung (Fälligkeiten + Verbrauch)
    this.version(8).stores({
      vacations: 'id, _cachedAt, _updatedAt',
      equipment: 'id, _cachedAt, _updatedAt',
      categories: 'id, _cachedAt, _updatedAt',
      mainCategories: 'id, _cachedAt, _updatedAt',
      tags: 'id, _cachedAt, _updatedAt',
      tagKategorien: 'id, reihenfolge, _cachedAt, _updatedAt',
      mitreisende: 'id, _cachedAt, _updatedAt',
      mitreisendenGruppen: 'id, sort_order, _cachedAt, _updatedAt',
      vacationMitreisende: 'id_compound, _vacationId, _cachedAt, _updatedAt',
      transportVehicles: 'id, _cachedAt, _updatedAt',
      packingItems: 'id, packliste_id, _vacationId, _cachedAt, _updatedAt',
      checklisten: 'id, reihenfolge, _cachedAt, _updatedAt',
      optimierungen: 'id, status, reihenfolge, _cachedAt, _updatedAt',
      faelligkeiten: 'id, naechste_faelligkeit, _cachedAt, _updatedAt',
      verbrauchMessungen: 'id, typ, urlaub_id, _cachedAt, _updatedAt',
      lastPosition: 'id, _cachedAt',
      packStatus: 'id, _cachedAt, _updatedAt',
      campingplaetze: 'id, _cachedAt, _updatedAt',
      campingplaetzeFotos: 'id, campingplatz_id, _cachedAt, _updatedAt',
      rastplaetze: 'id, bewertung, kategorie, _cachedAt, _updatedAt',
      routes: 'id, _cachedAt',
      segmentRoutes: 'id, _cachedAt',
      homeLocation: 'id, _cachedAt, _updatedAt',
      authUser: 'id, _cachedAt',
      syncQueue: '++id, table, timestamp, attempts',
    })
    // Version 9: Wartungs-Vorlagen
    this.version(9).stores({
      vacations: 'id, _cachedAt, _updatedAt',
      equipment: 'id, _cachedAt, _updatedAt',
      categories: 'id, _cachedAt, _updatedAt',
      mainCategories: 'id, _cachedAt, _updatedAt',
      tags: 'id, _cachedAt, _updatedAt',
      tagKategorien: 'id, reihenfolge, _cachedAt, _updatedAt',
      mitreisende: 'id, _cachedAt, _updatedAt',
      mitreisendenGruppen: 'id, sort_order, _cachedAt, _updatedAt',
      vacationMitreisende: 'id_compound, _vacationId, _cachedAt, _updatedAt',
      transportVehicles: 'id, _cachedAt, _updatedAt',
      packingItems: 'id, packliste_id, _vacationId, _cachedAt, _updatedAt',
      checklisten: 'id, reihenfolge, _cachedAt, _updatedAt',
      optimierungen: 'id, status, reihenfolge, _cachedAt, _updatedAt',
      faelligkeiten: 'id, naechste_faelligkeit, _cachedAt, _updatedAt',
      verbrauchMessungen: 'id, typ, urlaub_id, _cachedAt, _updatedAt',
      faelligkeitVorlagen: 'id, sort_order, _cachedAt, _updatedAt',
      lastPosition: 'id, _cachedAt',
      packStatus: 'id, _cachedAt, _updatedAt',
      campingplaetze: 'id, _cachedAt, _updatedAt',
      campingplaetzeFotos: 'id, campingplatz_id, _cachedAt, _updatedAt',
      rastplaetze: 'id, bewertung, kategorie, _cachedAt, _updatedAt',
      routes: 'id, _cachedAt',
      segmentRoutes: 'id, _cachedAt',
      homeLocation: 'id, _cachedAt, _updatedAt',
      authUser: 'id, _cachedAt',
      syncQueue: '++id, table, timestamp, attempts',
    })
    this.version(10).stores({
      attentionFeed: 'id',
    })
    this.version(11).stores({
      alternativeGroups: 'id, _cachedAt, _updatedAt',
    })
    // Version 12: Verbrauch-Medien-Konfiguration
    this.version(12).stores({
      verbrauchMedien: 'id, schluessel, ist_aktiv, sort_order, _cachedAt, _updatedAt',
    })
    // Version 13: Urlaubs-Transportauswahl
    this.version(13).stores({
      vacationTransports: 'id, _cachedAt, _updatedAt',
    })
    // Version 14: Aufenthalte für die Rast-Erkennung ohne Netz und Reiseprotokoll (#215)
    this.version(14).stores({
      reiseStays: 'id',
      reiseProtokoll: '++id, t',
    })
  }
}

// --- Datenbank je Nutzer (#351) ------------------------------------------------------------------

/** Name der früheren, nicht nutzergebundenen Datenbank (bis 1.7) */
export const LEGACY_OFFLINE_DB_NAME = 'CampingChecklisteOffline'
/** Solange noch kein Nutzer bekannt ist (vor dem ersten Login auf dem Gerät) */
export const ANON_OFFLINE_DB_NAME = 'camping-anonym'
/** localStorage: zuletzt aktiver Nutzer – damit offline die richtige Datenbank geöffnet wird */
export const ACTIVE_OFFLINE_USER_KEY = 'campcheck.offline-user'
/** localStorage: Team des aktiven Nutzers (#405); fehlt bei Geräten aus der Zeit vor 2.0.0 */
export const ACTIVE_OFFLINE_TEAM_KEY = 'campcheck.offline-team'


/** Datenbankname je Nutzer (und ab 2.0.0 je Mandant) */
export function offlineDbName(userId: string, mandantId?: string | null): string {
  return mandantId ? `camping-${userId}-${mandantId}` : `camping-${userId}`
}

/** Besitzer der aktiven Offline-Datenbank */
export interface OfflineBesitzer {
  userId: string
  /** `null`: Datenbank aus der Zeit vor 2.0.0 (nur je Nutzer) */
  mandantId: string | null
}

function readActiveOffline(): OfflineBesitzer | null {
  try {
    if (typeof localStorage === 'undefined') return null
    const userId = localStorage.getItem(ACTIVE_OFFLINE_USER_KEY)
    return userId ? { userId, mandantId: localStorage.getItem(ACTIVE_OFFLINE_TEAM_KEY) } : null
  } catch {
    return null
  }
}

/** Team der aktiven Offline-Daten – geht als `x-campcheck-team` an die API (#405) */
export function aktivesOfflineTeam(): string | null {
  return readActiveOffline()?.mandantId ?? null
}

function writeActiveOffline(besitzer: OfflineBesitzer | null): void {
  try {
    if (typeof localStorage === 'undefined') return
    if (besitzer) localStorage.setItem(ACTIVE_OFFLINE_USER_KEY, besitzer.userId)
    else localStorage.removeItem(ACTIVE_OFFLINE_USER_KEY)
    if (besitzer?.mandantId) localStorage.setItem(ACTIVE_OFFLINE_TEAM_KEY, besitzer.mandantId)
    else localStorage.removeItem(ACTIVE_OFFLINE_TEAM_KEY)
  } catch {
    /* privater Modus o. Ä. – dann gilt nur die laufende Sitzung */
  }
}

function besitzerDbName(besitzer: OfflineBesitzer | null): string {
  return besitzer ? offlineDbName(besitzer.userId, besitzer.mandantId) : ANON_OFFLINE_DB_NAME
}

/**
 * Was beim Aktivieren eines Nutzers/Teams mit den Offline-Daten passiert (#351, #405):
 * - `erstmals`: erster Nutzer auf dem Gerät – anonyme DB verwerfen, Alt-DB ggf. übernehmen
 * - `unveraendert`: gleicher Nutzer, gleiches Team
 * - `uebernehmen`: gleicher Nutzer, bisher DB nur je Nutzer (vor 2.0.0) – Inhalt samt Outbox ins Team kopieren
 * - `teamwechsel` / `nutzerwechsel`: Datenbank (inkl. Outbox) des Vorgängers und SW-Laufzeit-Caches löschen
 */
export type OfflineAktivierung = 'erstmals' | 'unveraendert' | 'uebernehmen' | 'teamwechsel' | 'nutzerwechsel'

export function planOfflineAktivierung(vorher: OfflineBesitzer | null, neu: OfflineBesitzer): OfflineAktivierung {
  if (!vorher) return 'erstmals'
  if (vorher.userId !== neu.userId) return 'nutzerwechsel'
  if (vorher.mandantId === neu.mandantId) return 'unveraendert'
  if (vorher.mandantId === null) return 'uebernehmen'
  // Server ohne Team-Angabe (älterer Stand): vorhandene Team-DB weiter nutzen
  if (neu.mandantId === null) return 'unveraendert'
  return 'teamwechsel'
}

let currentInstance: OfflineDB | null = null

function currentOfflineDb(): OfflineDB {
  if (!currentInstance) currentInstance = new OfflineDB(besitzerDbName(readActiveOffline()))
  return currentInstance
}

async function closeCurrentOfflineDb(): Promise<string | null> {
  if (!currentInstance) return null
  const name = currentInstance.name
  currentInstance.close()
  currentInstance = null
  return name
}

/**
 * Zugriff auf die Datenbank des aktiven Nutzers. Ein Proxy, damit alle bestehenden Aufrufer
 * (`offlineDb.vacations …`) nach einem Nutzerwechsel automatisch die neue Datenbank nutzen.
 */
export const offlineDb: OfflineDB = new Proxy({} as OfflineDB, {
  get(_target, prop) {
    const db = currentOfflineDb()
    const value = Reflect.get(db, prop, db) as unknown
    return typeof value === 'function' ? (value as (...args: unknown[]) => unknown).bind(db) : value
  },
})

/** Längste Wartezeit auf IndexedDB-Schritte beim Team-/Nutzerwechsel, die ein anderer Tab blockieren kann */
const DB_FRIST_MS = 2_000

/** Ergebnis von `promise`, nach `ms` aber `ersatz` – das Promise läuft dann im Hintergrund weiter */
export async function mitFrist<T>(promise: Promise<T>, ms: number, ersatz: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const frist = new Promise<T>((resolve) => {
    timer = setTimeout(() => resolve(ersatz), ms)
  })
  try {
    return await Promise.race([promise, frist])
  } finally {
    clearTimeout(timer)
  }
}

/**
 * Offline-Datenbank löschen, ohne daran hängen zu bleiben: Hält ein anderer Tab sie offen (Android-Chrome
 * friert Hintergrund-Tabs ein, die geben ihre Verbindung nicht frei), bleibt `Dexie.delete` blockiert, bis
 * der Tab geschlossen wird. Dann läuft das Löschen im Hintergrund weiter, die App wartet nicht darauf.
 */
async function loescheOfflineDbHoechstens(name: string): Promise<void> {
  const loeschen = Dexie.delete(name).catch((err: unknown) => {
    console.warn(`Offline-Datenbank ${name} konnte nicht gelöscht werden:`, err)
  })
  await mitFrist(loeschen, DB_FRIST_MS, undefined)
}

/** Laufzeit-Caches des Service Workers leeren (HTML/RSC/Bilder); Precache bleibt für offline */
export async function clearServiceWorkerRuntimeCaches(): Promise<void> {
  if (typeof caches === 'undefined') return
  const keys = await caches.keys()
  await Promise.all(
    keys.filter((key) => !key.startsWith('serwist-precache')).map((key) => caches.delete(key))
  )
}

async function kopiereAlleTabellen(von: OfflineDB, nach: OfflineDB): Promise<void> {
  for (const table of von.tables) {
    const rows = await table.toArray()
    if (rows.length > 0) await nach.table(table.name).bulkPut(rows)
  }
}

/**
 * Einmalige Übernahme aus der alten, nicht nutzergebundenen Datenbank: gehört sie diesem Nutzer
 * (zwischengespeicherter Auth-User), werden alle Tabellen inkl. Outbox kopiert; sonst verworfen.
 */
async function migrateLegacyOfflineDb(userId: string, target: OfflineDB): Promise<'uebernommen' | 'verworfen' | 'keine'> {
  if (!(await Dexie.exists(LEGACY_OFFLINE_DB_NAME))) return 'keine'
  const legacy = new OfflineDB(LEGACY_OFFLINE_DB_NAME)
  let result: 'uebernommen' | 'verworfen' = 'verworfen'
  try {
    const owner = await legacy.authUser.get('me')
    if (owner?.user_id === userId) {
      await kopiereAlleTabellen(legacy, target)
      result = 'uebernommen'
    }
  } catch (err) {
    console.warn('Übernahme der alten Offline-Daten fehlgeschlagen:', err)
  } finally {
    legacy.close()
    await Dexie.delete(LEGACY_OFFLINE_DB_NAME)
  }
  return result
}

/**
 * Beim App-Start, bevor offline Daten gelesen werden: Ist noch kein Nutzer aktiv, aber die alte
 * Datenbank vorhanden, deren Besitzer übernehmen – sonst wäre ein Gerät nach dem Update offline leer.
 */
export async function prepareOfflineDb(): Promise<void> {
  if (readActiveOffline() || !(await Dexie.exists(LEGACY_OFFLINE_DB_NAME))) return
  const legacy = new OfflineDB(LEGACY_OFFLINE_DB_NAME)
  let owner: string | undefined
  try {
    owner = (await legacy.authUser.get('me'))?.user_id
  } finally {
    legacy.close()
  }
  if (owner) await activateOfflineUser(owner, null)
}

async function outboxAnzahl(name: string): Promise<number> {
  const db = new OfflineDB(name)
  try {
    return await db.syncQueue.count()
  } finally {
    db.close()
  }
}

/**
 * Nutzer und Team für die Offline-Daten festlegen (nach /api/auth/me bzw. Teamwechsel), siehe
 * `planOfflineAktivierung`. `gewechselt` heißt: Daten des Vorgängers sind weg – neu laden.
 *
 * Teamwechsel ohne Rückfrage (z. B. neue Anmeldung landet im zuletzt auf einem anderen Gerät genutzten
 * Team): Hat das alte Team noch ungesendete Änderungen, bleibt seine Datenbank stehen und wird beim
 * Zurückwechseln weiter gesendet. Nur `ungesendetVerwerfen` (vom Nutzer bestätigt) löscht sie.
 */
export async function activateOfflineUser(
  userId: string,
  mandantId: string | null,
  opts: { ungesendetVerwerfen?: boolean } = {}
): Promise<'unveraendert' | 'aktiviert' | 'gewechselt'> {
  const vorher = readActiveOffline()
  const neu: OfflineBesitzer = { userId, mandantId }
  const plan = planOfflineAktivierung(vorher, neu)
  if (plan === 'unveraendert') return 'unveraendert'

  if (plan === 'uebernehmen') {
    // Bisherige Nutzer-DB gehört zum (bis 2.0.0 einzigen) Team – samt Outbox übernehmen
    await closeCurrentOfflineDb()
    const alt = new OfflineDB(besitzerDbName(vorher))
    const ziel = new OfflineDB(besitzerDbName(neu))
    try {
      await kopiereAlleTabellen(alt, ziel)
      // Ab jetzt schreibt die App in die Team-DB; was in der Zwischenzeit noch in die Outbox der
      // alten DB kam (laufender Sync, Mutation beim Start), vor dem Löschen nachziehen
      writeActiveOffline(neu)
      const spaet = await alt.syncQueue.toArray()
      if (spaet.length > 0) await ziel.syncQueue.bulkPut(spaet)
    } finally {
      alt.close()
      ziel.close()
    }
    await loescheOfflineDbHoechstens(besitzerDbName(vorher))
    return 'aktiviert'
  }

  await closeCurrentOfflineDb()
  const altName = besitzerDbName(vorher)
  const behalten =
    plan === 'teamwechsel' && !opts.ungesendetVerwerfen && (await mitFrist(outboxAnzahl(altName).catch(() => 1), DB_FRIST_MS, 1)) > 0
  // Erst umschalten, dann aufräumen: Ein blockiertes Löschen (alter Tab offen) darf den Wechsel nicht
  // aufhalten – sonst tragen alle Anfragen weiter das alte Team (409) und die Seiten laden endlos
  writeActiveOffline(neu)
  if (!behalten) await loescheOfflineDbHoechstens(altName)
  if (plan !== 'erstmals') await clearServiceWorkerRuntimeCaches()

  const db = currentOfflineDb()
  if (plan === 'erstmals') await migrateLegacyOfflineDb(userId, db)
  return plan === 'erstmals' ? 'aktiviert' : 'gewechselt'
}

/** Abmelden: Datenbank (inkl. Outbox) des Nutzers und SW-Laufzeit-Caches löschen */
export async function resetOfflineDataForLogout(): Promise<void> {
  const name = (await closeCurrentOfflineDb()) ?? besitzerDbName(readActiveOffline())
  writeActiveOffline(null)
  await loescheOfflineDbHoechstens(name)
  await clearServiceWorkerRuntimeCaches()
}

/**
 * Anderer Tab hat Nutzer oder Team gewechselt (#405): Dieser Tab zeigt sonst weiter Daten des alten
 * Teams und schreibt mit dem neuen Cookie ins falsche Team – dann neu laden. Gibt die Abmeldung zurück.
 */
export function beobachteOfflineBesitzer(beiWechsel: () => void): () => void {
  if (typeof window === 'undefined') return () => {}
  const handler = (e: StorageEvent) => {
    if ((e.key === ACTIVE_OFFLINE_USER_KEY || e.key === ACTIVE_OFFLINE_TEAM_KEY) && e.oldValue !== e.newValue) {
      beiWechsel()
    }
  }
  window.addEventListener('storage', handler)
  return () => window.removeEventListener('storage', handler)
}

/** Alle noch nicht gesendeten Änderungen (ausstehend und vom Server abgelehnt) – Warnung vor dem Abmelden */
export async function countUnsentChanges(): Promise<number> {
  return await offlineDb.syncQueue.count()
}

const now = () => Date.now()

/** Hilfsfunktion: Objekt mit Cache-Metadaten versehen */
function withMeta<T>(obj: T): T & { _cachedAt: number; _updatedAt: number } {
  const t = now()
  return { ...obj, _cachedAt: t, _updatedAt: t } as T & {
    _cachedAt: number
    _updatedAt: number
  }
}

/**
 * "Snapshot Replace": ersetzt eine Tabelle vollständig durch die übergebene Liste.
 * Nötig, weil ein reines bulkPut Datensätze, die serverseitig gelöscht wurden,
 * nicht aus dem lokalen Cache entfernen würde.
 */
async function snapshotReplace<T>(
  table: { clear: () => Promise<void>; bulkPut: (items: T[]) => Promise<unknown> },
  items: T[]
): Promise<void> {
  await table.clear()
  if (items.length > 0) {
    await table.bulkPut(items)
  }
}

export async function cacheVacations(items: Vacation[]): Promise<void> {
  const withMetaItems = items.map((v) => withMeta(v)) as CachedVacation[]
  await snapshotReplace(offlineDb.vacations, withMetaItems)
}

export async function cacheEquipment(items: EquipmentItem[]): Promise<void> {
  const withMetaItems = items.map((v) => withMeta(v)) as CachedEquipmentItem[]
  await snapshotReplace(offlineDb.equipment, withMetaItems)
}

export async function cacheAlternativeGroups(items: AlternativeGroup[]): Promise<void> {
  const withMetaItems = items.map((v) => withMeta(v)) as CachedAlternativeGroup[]
  await snapshotReplace(offlineDb.alternativeGroups, withMetaItems)
}

export async function cacheCategories(
  items: Array<Category & { hauptkategorie_titel?: string }>
): Promise<void> {
  const withMetaItems = items.map((v) => withMeta(v)) as CachedCategory[]
  await snapshotReplace(offlineDb.categories, withMetaItems)
}

export async function cacheMainCategories(items: MainCategory[]): Promise<void> {
  const withMetaItems = items.map((v) => withMeta(v)) as CachedMainCategory[]
  await snapshotReplace(offlineDb.mainCategories, withMetaItems)
}

export async function cacheTags(items: Tag[]): Promise<void> {
  const withMetaItems = items.map((v) => withMeta(v)) as CachedTag[]
  await snapshotReplace(offlineDb.tags, withMetaItems)
}

export async function cacheTagKategorien(items: TagKategorie[]): Promise<void> {
  const withMetaItems = items.map((v) => withMeta(v)) as CachedTagKategorie[]
  await snapshotReplace(offlineDb.tagKategorien, withMetaItems)
}

export async function cacheMitreisende(items: Mitreisender[]): Promise<void> {
  const withMetaItems = items.map((v) => withMeta(v)) as CachedMitreisender[]
  await snapshotReplace(offlineDb.mitreisende, withMetaItems)
}

export async function cacheMitreisendenGruppen(items: MitreisendenGruppe[]): Promise<void> {
  const withMetaItems = items.map((v) => withMeta(v)) as CachedMitreisendenGruppe[]
  await snapshotReplace(offlineDb.mitreisendenGruppen, withMetaItems)
}

/** Mitreisende, die einem konkreten Urlaub zugeordnet sind */
export async function cacheVacationMitreisende(
  vacationId: string,
  items: Mitreisender[]
): Promise<void> {
  await offlineDb.vacationMitreisende.where('_vacationId').equals(vacationId).delete()
  const withMetaItems = items.map((v) =>
    withMeta({
      ...v,
      id_compound: `${vacationId}|${v.id}`,
      _vacationId: vacationId,
    })
  ) as CachedVacationMitreisender[]
  if (withMetaItems.length > 0) {
    await offlineDb.vacationMitreisende.bulkPut(withMetaItems)
  }
}

export async function cacheTransportVehicles(
  items: TransportVehicle[]
): Promise<void> {
  const withMetaItems = items.map((v) => withMeta(v)) as CachedTransportVehicle[]
  await snapshotReplace(offlineDb.transportVehicles, withMetaItems)
}

export async function cacheVacationTransports(
  vacationId: string,
  transportIds: string[],
  mitreisendeSitz: Record<string, string | null> = {}
): Promise<void> {
  const t = now()
  await offlineDb.vacationTransports.put({
    id: vacationId,
    transportIds: [...new Set(transportIds.filter(Boolean))],
    mitreisendeSitz: { ...mitreisendeSitz },
    _cachedAt: t,
    _updatedAt: t,
  })
}

export async function getCachedVacationTransports(
  vacationId: string
): Promise<CachedVacationTransports | null> {
  try {
    const row = await offlineDb.vacationTransports.get(vacationId)
    return row ?? null
  } catch {
    return null
  }
}

export async function cachePackingItems(
  vacationId: string,
  items: PackingItem[]
): Promise<void> {
  await offlineDb.packingItems.where('_vacationId').equals(vacationId).delete()
  const withMetaItems = items.map((v) =>
    withMeta({ ...v, _vacationId: vacationId })
  ) as CachedPackingItem[]
  if (withMetaItems.length > 0) {
    await offlineDb.packingItems.bulkPut(withMetaItems)
  }
}

/** Komplette Checklisten-Liste cachen (Snapshot-Replace). */
export async function cacheChecklisten(
  items: ChecklisteMitStruktur[]
): Promise<void> {
  const withMetaItems = items.map((v) => withMeta(v)) as CachedChecklist[]
  await snapshotReplace(offlineDb.checklisten, withMetaItems)
}

export async function cacheAttentionFeed(feed: AttentionFeed): Promise<void> {
  const t = Date.now()
  await offlineDb.attentionFeed.put({
    id: 'current',
    feed,
    _cachedAt: t,
    _updatedAt: t,
  })
}

export async function getCachedAttentionFeed(): Promise<AttentionFeed | null> {
  try {
    const row = await offlineDb.attentionFeed.get('current')
    return row?.feed ?? null
  } catch {
    return null
  }
}

/** Optimierungen-Liste cachen (Snapshot-Replace). */
export async function cacheOptimierungen(items: Optimierung[]): Promise<void> {
  const withMetaItems = items.map((v) => withMeta(v)) as CachedOptimierung[]
  await snapshotReplace(offlineDb.optimierungen, withMetaItems)
}

/** Einzelne Optimierung upserten (z. B. nach Offline-Mutation). */
export async function cacheOptimierung(item: Optimierung): Promise<void> {
  await offlineDb.optimierungen.put(withMeta(item) as CachedOptimierung)
}

export async function removeCachedOptimierung(id: string): Promise<void> {
  await offlineDb.optimierungen.delete(id)
}

export async function cacheFaelligkeiten(items: Faelligkeit[]): Promise<void> {
  const withMetaItems = items.map((v) => withMeta(v)) as CachedFaelligkeit[]
  await snapshotReplace(offlineDb.faelligkeiten, withMetaItems)
}

export async function cacheFaelligkeit(item: Faelligkeit): Promise<void> {
  await offlineDb.faelligkeiten.put(withMeta(item) as CachedFaelligkeit)
}

export async function removeCachedFaelligkeit(id: string): Promise<void> {
  await offlineDb.faelligkeiten.delete(id)
}

export async function cacheVerbrauchMessungen(items: VerbrauchMessung[]): Promise<void> {
  const withMetaItems = items.map((v) => withMeta(v)) as CachedVerbrauchMessung[]
  await snapshotReplace(offlineDb.verbrauchMessungen, withMetaItems)
}

export async function cacheVerbrauchMedien(items: VerbrauchMedium[]): Promise<void> {
  const withMetaItems = items.map((v) => withMeta(v)) as CachedVerbrauchMedium[]
  await snapshotReplace(offlineDb.verbrauchMedien, withMetaItems)
}

export async function cacheFaelligkeitVorlagen(items: FaelligkeitVorlage[]): Promise<void> {
  const withMetaItems = items.map((v) => withMeta(v)) as CachedFaelligkeitVorlage[]
  await snapshotReplace(offlineDb.faelligkeitVorlagen, withMetaItems)
}

/** Zuletzt bekannte GPS-Position speichern */
export async function cacheLastPosition(lat: number, lng: number): Promise<void> {
  await offlineDb.lastPosition.put({
    id: 'last',
    lat,
    lng,
    _cachedAt: now(),
  })
}

/** Aufenthalte eines Urlaubs merken – nur der zuletzt benötigte Urlaub bleibt liegen */
export async function cacheReiseStays(vacationId: string, stays: VacationCampingStay[]): Promise<void> {
  await offlineDb.reiseStays.clear()
  await offlineDb.reiseStays.put({ id: vacationId, stays, _cachedAt: now() })
}

export async function getCachedReiseStays(vacationId: string): Promise<VacationCampingStay[] | null> {
  return (await offlineDb.reiseStays.get(vacationId))?.stays ?? null
}

/** Pack-Status pro Urlaub als ganzen Snapshot ablegen */
export async function cachePackStatus(
  vacationId: string,
  data: PackStatusData
): Promise<void> {
  const t = now()
  await offlineDb.packStatus.put({
    id: vacationId,
    data,
    _cachedAt: t,
    _updatedAt: t,
  })
}

/**
 * Stellt `aufwunschliste` und `top_favorit` für IndexedDB sicher (API + alte Cache-Zeilen).
 * `route_from_home` bleibt unverändert mitgeschrieben, sofern von der Liste geliefert.
 */
export function normalizeCampingplatzForOfflineCache(cp: Campingplatz): Campingplatz {
  return {
    ...cp,
    aufwunschliste: (cp as { aufwunschliste?: boolean }).aufwunschliste !== false,
    top_favorit: !!(cp as { top_favorit?: boolean }).top_favorit,
  }
}

export async function cacheCampingplaetze(
  items: Campingplatz[]
): Promise<void> {
  const withMetaItems = items
    .map((v) => withMeta(normalizeCampingplatzForOfflineCache(v)))
    .map((v) => v as CachedCampingplatz)
  await snapshotReplace(offlineDb.campingplaetze, withMetaItems)
}

export async function cacheCampingplatz(
  item: Campingplatz
): Promise<void> {
  await offlineDb.campingplaetze.put(
    withMeta(normalizeCampingplatzForOfflineCache(item)) as CachedCampingplatz
  )
}

export async function cacheRastplaetze(items: Rastplatz[]): Promise<void> {
  const withMetaItems = items.map((v) => withMeta(v)) as CachedRastplatz[]
  await snapshotReplace(offlineDb.rastplaetze, withMetaItems)
}

export async function cacheRastplatz(item: Rastplatz): Promise<void> {
  await offlineDb.rastplaetze.put(withMeta(item) as CachedRastplatz)
}

/** Fotos für genau einen Campingplatz spiegeln */
export async function cacheCampingplatzFotos(
  campingplatzId: string,
  items: CampingplatzFoto[]
): Promise<void> {
  await offlineDb.campingplaetzeFotos
    .where('campingplatz_id')
    .equals(campingplatzId)
    .delete()
  const withMetaItems = items.map((v) => withMeta(v)) as CachedCampingplatzFoto[]
  if (withMetaItems.length > 0) {
    await offlineDb.campingplaetzeFotos.bulkPut(withMetaItems)
  }
}

/** Routen-Cache für `${userId}|${campingplatzId}` schreiben. */
export async function cacheRoute(
  userId: string,
  entry: CampingplatzRouteCacheEntry
): Promise<void> {
  await offlineDb.routes.put({
    ...entry,
    id: `${userId}|${entry.campingplatz_id}`,
    _cachedAt: now(),
  })
}

export function segmentRouteCacheId(fromId: string, toId: string): string {
  return `${fromId}|${toId}`
}

/** Segment-Routen-Cache für `${fromId}|${toId}` schreiben. */
export async function cacheSegmentRoute(
  entry: CampingplatzSegmentRouteCacheEntry
): Promise<void> {
  await offlineDb.segmentRoutes.put({
    ...entry,
    id: segmentRouteCacheId(entry.from_campingplatz_id, entry.to_campingplatz_id),
    _cachedAt: now(),
  })
}

/** Segment-Route aus Offline-Cache lesen. */
export async function getCachedSegmentRoute(
  fromId: string,
  toId: string
): Promise<CampingplatzSegmentRouteCacheEntry | null> {
  const row = await offlineDb.segmentRoutes.get(segmentRouteCacheId(fromId, toId))
  if (!row) return null
  const { _cachedAt, id, ...rest } = row
  void _cachedAt
  void id
  return rest as CampingplatzSegmentRouteCacheEntry
}

/** Heimat-Adresse des Users (eine Zeile pro Gerät) */
export async function cacheHomeLocation(loc: {
  heimat_adresse: string | null
  heimat_lat: number | null
  heimat_lng: number | null
}): Promise<void> {
  const t = now()
  await offlineDb.homeLocation.put({
    id: 'me',
    heimat_adresse: loc.heimat_adresse,
    heimat_lat: loc.heimat_lat,
    heimat_lng: loc.heimat_lng,
    _cachedAt: t,
    _updatedAt: t,
  })
}

/** Letzten Auth-User in Cache schreiben (nur Read-Only-Spiegelung) */
export async function cacheAuthUser(user: {
  id: string
  email: string
  role: UserRole
  mitreisender_id: string | null
  personentyp?: Personentyp | null
  gruppe_id?: string | null
  permissions: string[]
  must_change_password?: boolean
  module?: string[]
}): Promise<void> {
  await offlineDb.authUser.put({
    id: 'me',
    user_id: user.id,
    email: user.email,
    role: user.role,
    mitreisender_id: user.mitreisender_id,
    personentyp: user.personentyp ?? null,
    gruppe_id: user.gruppe_id ?? null,
    permissions: user.permissions,
    must_change_password: user.must_change_password,
    module: user.module,
    _cachedAt: now(),
  })
}

/** Auth-Cache löschen (z. B. bei Logout) */
export async function clearAuthUser(): Promise<void> {
  await offlineDb.authUser.clear()
}
