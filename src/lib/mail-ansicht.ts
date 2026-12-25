/**
 * Buchungsmails im Browser lesbar machen (#201): Roh-Mail zerlegen und als abgeschottetes
 * HTML-Dokument für ein `<iframe sandbox srcdoc>` aufbereiten.
 *
 * Mail-HTML ist fremder Inhalt. Es gilt mehrfach abgesichert: Das iframe erlaubt keine Skripte, die
 * CSP im Dokument sperrt alles außer eingebetteten Bildern und Inline-Styles, und `bereinige`
 * entfernt aktive Elemente und Links, die keine normalen Web-/Mail-/Telefon-Adressen sind.
 */
import type PostalMime from 'postal-mime'

export type MailAnhang = {
  name: string
  /** Von uns festgelegter Typ – nie der Typ aus der Mail, wenn er nicht auf der Erlaubt-Liste steht */
  typ: string
  /** Im Browser gefahrlos zu öffnen (PDF, Rasterbild); alles andere nur herunterladen */
  anzeigbar: boolean
  daten: Uint8Array<ArrayBuffer>
}

export type GeleseneMail = {
  html: string | null
  text: string | null
  anhaenge: MailAnhang[]
  /** Eingebettete Bilder: Content-ID → data-URL */
  bilder: Record<string, string>
}

const RASTERBILDER = ['image/png', 'image/jpeg', 'image/gif', 'image/webp']
const ANZEIGBAR = ['application/pdf', ...RASTERBILDER]

/** Typ für Anzeige/Download; PDFs kommen oft als `application/octet-stream` */
export function anhangTyp(mimeType: string, name: string): string {
  const typ = mimeType.toLowerCase().split(';')[0]?.trim() ?? ''
  if (ANZEIGBAR.includes(typ)) return typ
  if (typ === 'image/jpg') return 'image/jpeg'
  if (/^application\/(octet-stream|x-pdf)$/.test(typ) && /\.pdf$/i.test(name)) return 'application/pdf'
  return 'application/octet-stream'
}

function contentId(wert: string): string {
  return wert.trim().replace(/^<|>$/g, '')
}

function alsBytes(inhalt: ArrayBuffer | Uint8Array | string): Uint8Array<ArrayBuffer> {
  if (typeof inhalt === 'string') return new TextEncoder().encode(inhalt)
  return new Uint8Array(inhalt)
}

function dataUrl(typ: string, bytes: Uint8Array): string {
  let binaer = ''
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binaer += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  }
  return `data:${typ};base64,${btoa(binaer)}`
}

/** Roh-Mail (.eml) zerlegen; der Parser wird erst hier geladen */
export async function leseMail(roh: ArrayBuffer): Promise<GeleseneMail> {
  const Parser = (await import('postal-mime')).default as typeof PostalMime
  const mail = await Parser.parse(roh, { maxNestingDepth: 48, maxRfc822NestingDepth: 3 })

  const html = mail.html?.trim() ? mail.html : null
  const anhaenge: MailAnhang[] = []
  const bilder: Record<string, string> = {}
  for (const teil of mail.attachments) {
    const name = teil.filename?.trim() || ''
    const typ = anhangTyp(teil.mimeType, name)
    const daten = alsBytes(teil.content)
    const cid = teil.contentId ? contentId(teil.contentId) : null
    if (html && cid && RASTERBILDER.includes(typ) && html.includes(cid)) {
      bilder[cid] = dataUrl(typ, daten)
      continue
    }
    anhaenge.push({ name, typ, anzeigbar: ANZEIGBAR.includes(typ), daten })
  }
  return { html, text: mail.text?.trim() ? mail.text : null, anhaenge, bilder }
}

const AKTIVE_ELEMENTE =
  'script, meta, base, link, title, iframe, frame, frameset, object, embed, applet, portal, template, noscript, audio, video'
const ERLAUBTE_LINKS = /^(https?|mailto|tel):/i
const EXTERN = /^\s*(https?:)?\/\//i
const EXTERN_IM_STYLE = /url\(\s*['"]?\s*(https?:)?\/\//i

/** Entfernt aktive Inhalte, setzt eingebettete Bilder ein; meldet, ob externe Bilder vorkommen */
function bereinige(doc: Document, bilder: Record<string, string>): boolean {
  let externeBilder = false
  doc.querySelectorAll(AKTIVE_ELEMENTE).forEach((el) => el.remove())
  for (const el of doc.querySelectorAll('*')) {
    for (const attr of [...el.attributes]) {
      const name = attr.name.toLowerCase()
      const wert = attr.value
      if (name.startsWith('on') || name === 'action' || name === 'formaction' || name === 'ping') {
        el.removeAttribute(attr.name)
      } else if (name === 'href' || name === 'xlink:href') {
        if (!ERLAUBTE_LINKS.test(wert.trim())) el.removeAttribute(attr.name)
      } else if (name === 'src' && /^\s*cid:/i.test(wert)) {
        const cid = wert.trim().slice(4)
        let dekodiert = cid
        try {
          dekodiert = decodeURIComponent(cid)
        } catch {
          // keine gültige Kodierung – unverändert suchen
        }
        const bild = bilder[cid] ?? bilder[dekodiert]
        if (bild) el.setAttribute('src', bild)
        else el.removeAttribute('src')
      } else if ((name === 'src' || name === 'srcset' || name === 'background') && EXTERN.test(wert)) {
        externeBilder = true
      } else if (name === 'style' && EXTERN_IM_STYLE.test(wert)) {
        externeBilder = true
      }
    }
    if (el.localName === 'a' || el.localName === 'area') {
      el.setAttribute('target', '_blank')
      el.setAttribute('rel', 'noopener noreferrer')
    }
    if (el.localName === 'style' && EXTERN_IM_STYLE.test(el.textContent ?? '')) externeBilder = true
  }
  return externeBilder
}

/** Ab dieser festen Breite (px) passt ein Element nicht mehr auf ein Smartphone */
const BREIT_AB = 280

const inPixel = (wert: string | null): number => (/^\s*\d+(\.\d+)?\s*(px)?\s*$/i.test(wert ?? '') ? parseFloat(wert!) : 0)

/** Feste Breiten in „höchstens so breit“ umwandeln: am PC wie im Original, am Smartphone umgebrochen */
function macheFliessend(doc: Document): void {
  for (const el of doc.body.querySelectorAll<HTMLElement>('[width], [style]')) {
    if (inPixel(el.style.minWidth) >= BREIT_AB) el.style.minWidth = '0'
    const breite = inPixel(el.style.width) || inPixel(el.getAttribute('width'))
    if (breite < BREIT_AB) continue
    el.removeAttribute('width')
    const zelle = el.localName === 'td' || el.localName === 'th'
    el.style.setProperty('width', zelle ? 'auto' : '100%', 'important')
    if (!zelle) el.style.setProperty('max-width', `${breite}px`, 'important')
    if (el.localName === 'img') el.style.setProperty('height', 'auto', 'important')
    else el.style.boxSizing = 'border-box'
  }
}

/** Mail-HTML als eigenständiges Dokument für das abgeschottete iframe (nur im Browser: DOMParser) */
export function baueMailDokument(
  mail: Pick<GeleseneMail, 'html' | 'bilder'>,
  opts: { externeBilder: boolean }
): { dokument: string; hatExterneBilder: boolean } {
  const doc = new DOMParser().parseFromString(mail.html ?? '', 'text/html')
  const hatExterneBilder = bereinige(doc, mail.bilder)
  macheFliessend(doc)
  const csp = [
    "default-src 'none'",
    "style-src 'unsafe-inline'",
    `img-src data:${opts.externeBilder ? ' https:' : ''}`,
    ...(opts.externeBilder ? ['upgrade-insecure-requests'] : []),
  ].join('; ')
  // Mails sind für hellen Hintergrund gestaltet – auch im dunklen Farbschema
  const kopf = [
    '<meta charset="utf-8">',
    `<meta http-equiv="Content-Security-Policy" content="${csp}">`,
    '<meta name="referrer" content="no-referrer">',
    '<style>:root{color-scheme:light}body{margin:0;padding:12px;background:#fff;color:#111;font-family:system-ui,sans-serif;overflow-wrap:break-word}</style>',
  ].join('')
  doc.head.insertAdjacentHTML('afterbegin', kopf)
  // Nach den Styles der Mail: feste Höhen und Ränder am Rumpf stören die Höhenmessung,
  // senkrecht scrollt nur der Dialog um das iframe
  doc.head.insertAdjacentHTML(
    'beforeend',
    '<style>html,body{height:auto!important;min-height:0!important;width:auto!important;min-width:0!important;margin:0!important}html{overflow-x:auto!important;overflow-y:hidden!important}body{overflow:visible!important}' +
      'img:not([style*="max-width"]){max-width:100%!important}</style>'
  )
  return { dokument: `<!DOCTYPE html>${doc.documentElement.outerHTML}`, hatExterneBilder }
}
