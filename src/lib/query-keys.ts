/**
 * Query-Keys an einer Stelle (#246) – für `useQuery`, `setQueryData` und `invalidateQueries`.
 * Konvention: `[bereich, ...parameter]`; `invalidateQueries({ queryKey: queryKeys.x.all })`
 * trifft alle Varianten eines Bereichs.
 */
export const queryKeys = {
  vacations: {
    list: ['vacations', 'list'] as const,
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
    forPackliste: (vacationId: string | null, usedIdsKey: string) =>
      ['transport-vehicles', 'packliste', { vacationId, usedIdsKey }] as const,
  },
  campingplaetze: {
    all: ['campingplaetze'] as const,
    list: ['campingplaetze', 'list'] as const,
  },
  faelligkeitVorlagen: {
    list: ['faelligkeit-vorlagen', 'list'] as const,
  },
  verbrauchMedien: {
    list: ['verbrauch-medien', 'list'] as const,
  },
  rastplaetze: {
    all: ['rastplaetze'] as const,
    list: (includeArchived: boolean) => ['rastplaetze', 'list', { includeArchived }] as const,
  },
}
