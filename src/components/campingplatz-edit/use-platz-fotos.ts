'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { PlacePhotoForPicker } from '@/components/campingplatz-address-autocomplete'
import type { ApiResponse } from '@/lib/api-types'
import { campingplatzFotoImageSrc } from '@/lib/campingplatz-photo-url'
import { prepareCampingplatzUploadFile } from '@/lib/compress-upload-image'
import type { CampingplatzFoto } from '@/lib/db/types'
import { placesPhotoProxyUrl } from '@/lib/places-photo'

export type PlatzFoto = { key: string; src: string } & (
  | { art: 'gespeichert'; foto: CampingplatzFoto }
  | { art: 'google'; foto: PlacePhotoForPicker }
  | { art: 'datei'; datei: File }
)

const gespeichertesFoto = (foto: CampingplatzFoto): PlatzFoto => ({
  key: foto.id,
  art: 'gespeichert',
  foto,
  src: campingplatzFotoImageSrc(foto.id, 400),
})

const googleName = (f: PlatzFoto) =>
  f.art === 'google' ? f.foto.name : f.art === 'gespeichert' ? f.foto.google_photo_name : null

function quellen(f: PlatzFoto): string[] {
  if (f.art === 'google') return f.foto.authorAttributions ?? []
  if (f.art !== 'gespeichert' || !f.foto.google_attributions_json) return []
  try {
    return JSON.parse(f.foto.google_attributions_json) as string[]
  } catch {
    return []
  }
}

async function gelungen(anfrage: Promise<Response>): Promise<boolean> {
  try {
    return ((await (await anfrage).json()) as ApiResponse<unknown>).success === true
  } catch {
    return false
  }
}

async function ladeGespeicherte(platzId: string): Promise<CampingplatzFoto[] | null> {
  try {
    const res = await fetch(`/api/campingplaetze/${platzId}/fotos`)
    const data = (await res.json()) as ApiResponse<CampingplatzFoto[]>
    return data.success && data.data ? data.data : null
  } catch {
    return null
  }
}

/**
 * Fotos im Campingplatz-Dialog. Hinzufügen, Löschen und Titelbild gelten wie alle anderen Felder erst
 * mit dem Speichern; bis dahin lässt sich ein gelöschtes Foto zurückholen.
 */
export function usePlatzFotos(open: boolean, platzId: string | null) {
  const [gespeichert, setGespeichert] = useState<CampingplatzFoto[]>([])
  const [fotos, setFotos] = useState<PlatzFoto[]>([])
  const [gewaehltesTitelbild, setGewaehltesTitelbild] = useState<string | null>(null)
  const [entfernt, setEntfernt] = useState<{ foto: PlatzFoto; index: number; titelbild: boolean } | null>(null)
  const [google, setGoogle] = useState<PlacePhotoForPicker[]>([])
  const [laedt, setLaedt] = useState(false)
  const adressenRef = useRef<string[]>([])

  const leeren = useCallback(() => {
    adressenRef.current.forEach((url) => URL.revokeObjectURL(url))
    adressenRef.current = []
    setGespeichert([])
    setFotos([])
    setGewaehltesTitelbild(null)
    setEntfernt(null)
    setGoogle([])
  }, [])

  useEffect(() => {
    leeren()
    if (!open || !platzId) return
    let abgebrochen = false
    setLaedt(true)
    void ladeGespeicherte(platzId).then((liste) => {
      if (abgebrochen) return
      setLaedt(false)
      if (!liste) return
      setGespeichert(liste)
      setFotos((prev) => [...liste.map(gespeichertesFoto), ...prev])
    })
    return () => {
      abgebrochen = true
      setLaedt(false)
    }
  }, [open, platzId, leeren])

  useEffect(() => leeren, [leeren])

  const titelbild = useMemo(() => {
    const vorhanden = (key: string | null | undefined) => !!key && fotos.some((f) => f.key === key)
    if (vorhanden(gewaehltesTitelbild)) return gewaehltesTitelbild
    const bisher = gespeichert.find((f) => f.is_cover)?.id
    return vorhanden(bisher) ? bisher! : (fotos[0]?.key ?? null)
  }, [fotos, gespeichert, gewaehltesTitelbild])

  const entferne = (key: string) => {
    const index = fotos.findIndex((f) => f.key === key)
    const foto = fotos[index]
    if (!foto) return
    setEntfernt({ foto, index, titelbild: titelbild === key })
    setFotos((prev) => prev.filter((f) => f.key !== key))
  }

  const holeZurueck = () => {
    if (!entfernt) return
    setFotos((prev) => [...prev.slice(0, entfernt.index), entfernt.foto, ...prev.slice(entfernt.index)])
    if (entfernt.titelbild) setGewaehltesTitelbild(entfernt.foto.key)
    setEntfernt(null)
  }

  const dateienDazu = async (dateien: File[]) => {
    const fertig = await Promise.all(dateien.map((d) => prepareCampingplatzUploadFile(d)))
    setEntfernt(null)
    setFotos((prev) => [
      ...prev,
      ...fertig.map((datei): PlatzFoto => {
        const src = URL.createObjectURL(datei)
        adressenRef.current.push(src)
        return { key: src, src, art: 'datei', datei }
      }),
    ])
  }

  const uebernommenesGoogleFoto = (name: string) => fotos.find((f) => googleName(f) === name)

  const schalteGoogle = (foto: PlacePhotoForPicker) => {
    const vorhanden = uebernommenesGoogleFoto(foto.name)
    if (vorhanden) return entferne(vorhanden.key)
    // Eben erst entferntes Foto: dasselbe zurückholen statt ein zweites Mal von Google zu laden
    if (entfernt && googleName(entfernt.foto) === foto.name) return holeZurueck()
    setEntfernt(null)
    setFotos((prev) => [
      ...prev,
      { key: foto.name, src: placesPhotoProxyUrl(foto.name, 400), art: 'google', foto },
    ])
  }

  /** Nach dem Speichern des Platzes; liefert die Zahl der Fotos, bei denen es nicht geklappt hat. */
  const speichere = async (id: string): Promise<number> => {
    const url = `/api/campingplaetze/${id}/fotos`
    const offen: PlatzFoto[] = []
    let fehler = 0
    for (const f of fotos) {
      if (f.art === 'gespeichert') continue
      const setAsCover = f.key === titelbild
      let body: BodyInit
      if (f.art === 'google') {
        body = JSON.stringify({
          google_photo_name: f.foto.name,
          google_attributions: f.foto.authorAttributions,
          importToR2: true,
          setAsCover,
        })
      } else {
        body = new FormData()
        body.append('file', f.datei)
        body.append('setAsCover', String(setAsCover))
      }
      const headers = f.art === 'google' ? { 'Content-Type': 'application/json' } : undefined
      if (!(await gelungen(fetch(url, { method: 'POST', headers, body })))) offen.push(f)
    }
    const neuesTitelbild = fotos.find((f) => f.key === titelbild)
    if (neuesTitelbild?.art === 'gespeichert' && !neuesTitelbild.foto.is_cover) {
      const ok = await gelungen(
        fetch(`${url}/${neuesTitelbild.key}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ setCover: true }),
        })
      )
      if (!ok) fehler++
    }
    for (const g of gespeichert) {
      if (fotos.some((f) => f.key === g.id)) continue
      if (!(await gelungen(fetch(`${url}/${g.id}`, { method: 'DELETE' })))) fehler++
    }
    fehler += offen.length
    if (fehler > 0) {
      // Der Dialog bleibt offen: Gespeichertes nicht noch einmal schicken, Misslungenes behalten
      const liste = (await ladeGespeicherte(id)) ?? gespeichert
      setGespeichert(liste)
      setFotos([...liste.map(gespeichertesFoto), ...offen])
      setEntfernt(null)
    }
    return fehler
  }

  const geaendert =
    fotos.some((f) => f.art !== 'gespeichert') ||
    gespeichert.some((g) => !fotos.some((f) => f.key === g.id)) ||
    (titelbild !== null && titelbild !== (gespeichert.find((f) => f.is_cover)?.id ?? titelbild))

  return {
    fotos,
    laedt,
    titelbild,
    setTitelbild: setGewaehltesTitelbild,
    entfernt: entfernt !== null,
    entferne,
    holeZurueck,
    dateienDazu,
    google,
    setGoogle,
    istUebernommen: (name: string) => !!uebernommenesGoogleFoto(name),
    schalteGoogle,
    speichere,
    geaendert,
    /** Google-Name des gespeicherten Titelbilds (für `photo_name`); `undefined` ohne gespeicherte Fotos */
    coverGoogleName: gespeichert.length
      ? (gespeichert.find((f) => f.is_cover)?.google_photo_name ?? null)
      : undefined,
    quellen: [...new Set([...fotos.flatMap(quellen), ...google.flatMap((g) => g.authorAttributions ?? [])])].filter(
      Boolean
    ),
  }
}

export type PlatzFotos = ReturnType<typeof usePlatzFotos>
