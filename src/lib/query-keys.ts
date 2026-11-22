/**
 * Query-Keys an einer Stelle (#246) – für `useQuery`, `setQueryData` und `invalidateQueries`.
 * Konvention: `[bereich, ...parameter]`; `invalidateQueries({ queryKey: queryKeys.x.all })`
 * trifft alle Varianten eines Bereichs.
 */
export const queryKeys = {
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
