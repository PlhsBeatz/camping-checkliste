/**
 * Query-Keys an einer Stelle (#246) – für `useQuery`, `setQueryData` und `invalidateQueries`.
 * Konvention: `[bereich, ...parameter]`; `invalidateQueries({ queryKey: queryKeys.x.all })`
 * trifft alle Varianten eines Bereichs.
 */
export const queryKeys = {
  einrichtung: {
    stand: ['einrichtung', 'stand'] as const,
    extras: ['einrichtung', 'extras'] as const,
  },
  profile: {
    homeLocation: (userId: string | null) => ['profile', 'home-location', userId] as const,
    pushSettings: ['profile', 'push-settings'] as const,
  },
  suggestions: {
    all: ['suggestions'] as const,
    list: ['suggestions', 'list'] as const,
    platzplan: (campingplatzId: string) => ['suggestions', 'platzplan', campingplatzId] as const,
  },
  tags: {
    list: ['tags', 'list'] as const,
  },
  tagKategorien: {
    list: ['tag-kategorien', 'list'] as const,
  },
  mitreisende: {
    all: ['mitreisende'] as const,
    list: ['mitreisende', 'list'] as const,
    withGruppen: ['mitreisende', 'with-gruppen'] as const,
  },
  vacations: {
    list: ['vacations', 'list'] as const,
    detail: (id: string) => ['vacations', 'detail', id] as const,
    /** Campingplätze aller Urlaube (Urlaubsliste) */
    plaetze: ['vacations', 'plaetze'] as const,
    /** Aufenthalte für die Rast-Erkennung (mit Offline-Kopie) */
    reiseStays: (id: string) => ['vacations', 'reise-stays', id] as const,
    packstand: (id: string) => ['vacations', 'packstand', id] as const,
    mailOriginal: (emailId: string) => ['vacations', 'mail-original', emailId] as const,
  },
  weather: {
    forecast: (lat: number, lng: number, start: string, end: string) =>
      ['weather', 'forecast', { lat, lng, start, end }] as const,
  },
  equipment: {
    list: ['equipment-items', 'list'] as const,
  },
  categories: {
    list: ['categories', 'list'] as const,
  },
  mainCategories: {
    list: ['main-categories', 'list'] as const,
  },
  transportVehicles: {
    all: ['transport-vehicles'] as const,
    list: ['transport-vehicles', 'list'] as const,
    forPackliste: (vacationId: string | null, usedIdsKey: string) =>
      ['transport-vehicles', 'packliste', { vacationId, usedIdsKey }] as const,
  },
  campingplaetze: {
    all: ['campingplaetze'] as const,
    list: ['campingplaetze', 'list'] as const,
    detail: (id: string) => ['campingplaetze', 'detail', id] as const,
  },
  checklisten: {
    tree: ['checklisten', 'tree'] as const,
  },
  attention: {
    feed: ['attention', 'feed'] as const,
  },
  packStatus: {
    detail: (vacationId: string) => ['pack-status', vacationId] as const,
  },
  optimierungen: {
    all: ['optimierungen'] as const,
    list: ['optimierungen', 'list'] as const,
    detail: (id: string) => ['optimierungen', 'detail', id] as const,
    fotos: (id: string) => ['optimierungen', 'fotos', id] as const,
  },
  feedback: {
    mine: ['feedback', 'mine'] as const,
    roadmap: ['feedback', 'roadmap'] as const,
  },
  faelligkeiten: {
    all: ['faelligkeiten'] as const,
    dashboard: ['faelligkeiten', 'dashboard'] as const,
    equipmentLinks: ['faelligkeiten', 'equipment-links'] as const,
  },
  faelligkeitVorlagen: {
    list: ['faelligkeit-vorlagen', 'list'] as const,
  },
  verbrauchMedien: {
    list: ['verbrauch-medien', 'list'] as const,
    active: ['verbrauch-medien', 'active'] as const,
  },
  verbrauchMessungen: {
    list: ['verbrauch-messungen', 'list'] as const,
  },
  integrationen: {
    buchungsmailAbsender: ['integrationen', 'buchungsmail-absender'] as const,
  },
  apiNutzung: {
    list: ['api-nutzung', 'list'] as const,
  },
  module: {
    list: ['module'] as const,
  },
  betrieb: {
    /** Präfix von Suche und Detail – ein Invalidate frischt alle Team-Ansichten auf */
    mandanten: ['betrieb', 'mandanten'] as const,
    mandantenSuche: (suche: string) => ['betrieb', 'mandanten', 'suche', suche] as const,
    mandant: (id: string) => ['betrieb', 'mandanten', 'detail', id] as const,
    protokoll: ['betrieb', 'protokoll'] as const,
    plattform: ['betrieb', 'plattform'] as const,
    nutzung: ['betrieb', 'nutzung'] as const,
    module: (id: string) => ['betrieb', 'module', id] as const,
  },
  rastplaetze: {
    all: ['rastplaetze'] as const,
    list: (includeArchived: boolean) => ['rastplaetze', 'list', { includeArchived }] as const,
  },
}
