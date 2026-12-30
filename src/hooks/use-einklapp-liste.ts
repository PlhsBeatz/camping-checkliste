import { useEffect, useState } from 'react'
import { ZEILE_ZU_MS } from '@/components/einklapp-zeile'
import { ruhendeEintraege, verschmelzeEinklappListe, type EinklappEintrag } from '@/lib/einklapp-liste'

/**
 * Liste, deren Einträge beim Verschwinden zusammenklappen und beim Dazukommen aufklappen.
 * Verschwundene bleiben dafür kurz in der Rückgabe; Überschriften und Leerzustand richten sich
 * deshalb nach ihr und nicht nach `items`. Wechselt `kontext` (Laden, Filter), bewegt sich nichts.
 *
 * Die Elemente von `items` müssen zwischen den Renderings dieselben Objekte bleiben (Query-Daten, `useMemo`).
 */
export function useEinklappListe<T>(
  items: readonly T[],
  schluessel: (item: T) => string,
  kontext: string
): EinklappEintrag<T>[] {
  const [stand, setStand] = useState(() => ({
    items,
    kontext,
    eintraege: ruhendeEintraege(items, schluessel),
  }))

  let { eintraege } = stand
  const geaendert = stand.items.length !== items.length || stand.items.some((item, i) => item !== items[i])
  if (geaendert || stand.kontext !== kontext) {
    eintraege =
      stand.kontext === kontext
        ? verschmelzeEinklappListe(stand.eintraege, items, schluessel)
        : ruhendeEintraege(items, schluessel)
    setStand({ items, kontext, eintraege })
  }

  useEffect(() => {
    if (!eintraege.some((e) => e.bewegung)) return
    const timer = setTimeout(
      () =>
        setStand((s) => ({
          ...s,
          eintraege: s.eintraege.filter((e) => e.bewegung !== 'zu').map((e) => ({ ...e, bewegung: null })),
        })),
      ZEILE_ZU_MS
    )
    return () => clearTimeout(timer)
  }, [eintraege])

  return eintraege
}
