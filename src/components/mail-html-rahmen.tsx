'use client'

import { useCallback, useEffect, useRef } from 'react'

/**
 * Zeigt das aufbereitete Mail-Dokument abgeschottet an (#201). Ohne `allow-scripts`; `allow-same-origin`
 * dient nur dazu, Höhe und Breite zu messen – ohne Skripte kann die Mail damit nichts anfangen.
 * Feste Breiten brechen um (`baueMailDokument`); was dann noch übersteht, wird bis zur Lesbarkeitsgrenze
 * verkleinert und erst danach seitlich gescrollt. Senkrecht scrollt der Dialog.
 */
const KLEINSTER_ZOOM = 0.7

export function MailHtmlRahmen({ dokument, title }: { dokument: string; title: string }) {
  const rahmen = useRef<HTMLIFrameElement>(null)
  const beobachter = useRef<ResizeObserver | null>(null)

  const passeAn = useCallback(() => {
    const el = rahmen.current
    const doc = el?.contentDocument
    if (!el || !doc?.body || el.clientWidth === 0) return
    doc.body.style.zoom = '1'
    const breite = doc.documentElement.scrollWidth
    if (breite > el.clientWidth) doc.body.style.zoom = String(Math.max(KLEINSTER_ZOOM, el.clientWidth / breite))
    el.style.height = `${Math.ceil(doc.body.getBoundingClientRect().height)}px`
  }, [])

  const geladen = useCallback(() => {
    passeAn()
    // Bilder laden nach dem Öffnen weiter und verändern die Höhe
    rahmen.current?.contentDocument?.querySelectorAll('img').forEach((img) => {
      if (!img.complete) img.addEventListener('load', passeAn, { once: true })
    })
  }, [passeAn])

  useEffect(() => {
    const el = rahmen.current
    if (!el) return
    let breite = 0
    beobachter.current = new ResizeObserver(() => {
      // Nur auf Breitenänderungen reagieren – die Höhe setzen wir selbst
      if (el.clientWidth === breite) return
      breite = el.clientWidth
      passeAn()
    })
    beobachter.current.observe(el)
    return () => beobachter.current?.disconnect()
  }, [passeAn])

  return (
    // Rahmenlinie außen: Am iframe selbst verkleinert sie den Inhaltsbereich, die Mail bekäme eine
    // eigene Scrollleiste und finge Wischen und Mausrad ab
    <div className="overflow-hidden rounded-lg border border-subtle bg-white">
      <iframe
        ref={rahmen}
        title={title}
        sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox"
        referrerPolicy="no-referrer"
        srcDoc={dokument}
        onLoad={geladen}
        className="block h-40 w-full"
      />
    </div>
  )
}
