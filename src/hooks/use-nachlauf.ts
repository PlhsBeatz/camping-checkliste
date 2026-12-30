import { useEffect, useState } from 'react'

const LEER: ReadonlySet<string> = new Set()

/**
 * Hält Einträge, die gerade aus der Liste verschwinden, noch `dauerMs` fest – so bleiben
 * Überschrift und Tab stehen, bis die letzte Zeile zusammengeklappt ist.
 * Bei neuem `kontext` (Profil, Filter, Tab) entfällt der Nachlauf.
 */
export function useNachlauf(
  sichtbar: ReadonlySet<string>,
  ausgeblendet: ReadonlySet<string>,
  kontext: string,
  dauerMs: number
): ReadonlySet<string> {
  const [stand, setStand] = useState({ sichtbar, kontext })
  const [gehend, setGehend] = useState(LEER)

  if (stand.sichtbar !== sichtbar || stand.kontext !== kontext) {
    setStand({ sichtbar, kontext })
    if (stand.kontext !== kontext) {
      if (gehend.size > 0) setGehend(LEER)
    } else {
      const neu = [...stand.sichtbar].filter((id) => ausgeblendet.has(id))
      if (neu.length > 0) setGehend(new Set([...gehend, ...neu]))
    }
  }

  useEffect(() => {
    if (gehend.size === 0) return
    const timer = setTimeout(() => setGehend(LEER), dauerMs)
    return () => clearTimeout(timer)
  }, [gehend, dauerMs])

  return gehend
}
