export interface EinklappEintrag<T> {
  key: string
  item: T
  /** `zu`: schon aus den Daten verschwunden, klappt gerade zusammen; `auf`: gerade dazugekommen */
  bewegung: 'zu' | 'auf' | null
}

/** Einträge ohne Bewegung, z. B. beim Laden oder nach einem Filterwechsel */
export function ruhendeEintraege<T>(items: readonly T[], schluessel: (item: T) => string): EinklappEintrag<T>[] {
  return items.map((item) => ({ key: schluessel(item), item, bewegung: null }))
}

/**
 * Führt die angezeigte Liste mit dem neuen Stand zusammen: Verschwundene Einträge bleiben hinter
 * ihrem bisherigen Vorgänger stehen (`zu`), neue klappen auf.
 */
export function verschmelzeEinklappListe<T>(
  angezeigt: readonly EinklappEintrag<T>[],
  items: readonly T[],
  schluessel: (item: T) => string
): EinklappEintrag<T>[] {
  const bisher = new Map(angezeigt.map((e) => [e.key, e.bewegung]))
  const ergebnis: EinklappEintrag<T>[] = items.map((item) => {
    const key = schluessel(item)
    const vorher = bisher.get(key)
    return { key, item, bewegung: vorher === undefined || vorher === 'zu' ? 'auf' : vorher }
  })

  let stelle = 0
  for (const eintrag of angezeigt) {
    const index = ergebnis.findIndex((e) => e.key === eintrag.key)
    if (index >= 0) {
      stelle = index + 1
      continue
    }
    ergebnis.splice(stelle, 0, { ...eintrag, bewegung: 'zu' })
    stelle += 1
  }
  return ergebnis
}
