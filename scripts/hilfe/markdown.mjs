/**
 * Wandelt ein Handbuch-Kapitel (`docs/handbuch/*.md`) in fertige Daten für die Hilfeseite um.
 * Läuft nur beim Bauen (siehe handbuch-loader.mjs) und in den Tests – der Worker verarbeitet
 * kein Markdown.
 *
 * Bewusst nur der Umfang, den das Handbuch nutzt. Alles andere wirft einen Fehler, damit neues
 * Markdown nicht unbemerkt falsch in der App erscheint. Typen: src/lib/hilfe/typen.ts
 */

const REPO_DOCS = 'https://github.com/PlhsBeatz/camping-checkliste/blob/main/'

/** Sprungmarke wie auf GitHub: „Zuladung: Pack-Status“ → `zuladung-pack-status` */
export function sprungmarke(text) {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, '')
    .replace(/\s/g, '-')
}

/** Kapitel → App-Link, andere Dateien im Repo → GitHub, Webadressen bleiben */
export function linkziel(href) {
  if (/^https?:\/\//.test(href)) return href
  const kapitel = /^(?:([\w-]+)\.md)?(#.+)?$/.exec(href)
  if (kapitel && href) {
    const [, datei, anker = ''] = kapitel
    if (!datei) return anker
    return `/hilfe${datei === 'README' ? '' : `/${datei}`}${anker}`
  }
  return new URL(href, `${REPO_DOCS}docs/handbuch/`).href
}

const INLINE = /\*\*(.+?)\*\*|<b>(.+?)<\/b>|\*([^*]+)\*|\[([^\]]+)\]\(((?:[^()\s]|\([^()\s]*\))+)\)/

/** Fließtext mit Fett, Kursiv und Links */
export function inline(text) {
  const teile = []
  let rest = text
  while (rest) {
    const m = INLINE.exec(rest)
    const davor = m ? rest.slice(0, m.index) : rest
    if (/<\/?\w|`|\]\(|\*\*/.test(davor)) throw new Error(`Handbuch: nicht unterstützter Text „${davor.trim()}“`)
    if (davor) teile.push(davor)
    if (!m) break
    if (m[1] ?? m[2]) teile.push({ art: 'fett', inhalt: inline(m[1] ?? m[2]) })
    else if (m[3]) teile.push({ art: 'kursiv', inhalt: inline(m[3]) })
    else teile.push({ art: 'link', href: linkziel(m[5]), inhalt: inline(m[4]) })
    rest = rest.slice(m.index + m[0].length)
  }
  return teile
}

export function klartext(inhalt) {
  return inhalt.map((t) => (typeof t === 'string' ? t : klartext(t.inhalt))).join('')
}

function bild(tag) {
  const attr = (name) => new RegExp(`\\b${name}="([^"]*)"`).exec(tag)?.[1]
  const quelle = attr('src')
  const alt = attr('alt')
  if (!quelle || !alt) throw new Error(`Handbuch: Bild ohne src oder alt: ${tag}`)
  return { quelle, alt }
}

const zellen = (zeile) =>
  zeile
    .replace(/^\||\|\s*$/g, '')
    .split('|')
    .map((z) => inline(z.trim()))

/** HTML-Tabelle: nur Bilder nebeneinander, optional eine zweite Zeile mit Bildtexten */
function bilderreihe(html) {
  const zeilen = [...html.matchAll(/<tr>([\s\S]*?)<\/tr>/g)].map((r) =>
    [...r[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((z) => z[1].trim())
  )
  const [bilder = [], texte] = zeilen
  if (zeilen.length > 2 || bilder.length === 0 || (texte && texte.length !== bilder.length))
    throw new Error('Handbuch: HTML-Tabellen dürfen nur Bilder und eine Zeile Bildtexte enthalten')
  return {
    art: 'bilder',
    bilder: bilder.map((z, i) => ({ ...bild(z), ...(texte ? { text: inline(texte[i]) } : {}) })),
  }
}

/** Kopf- und Fußzeile mit Kapitel-Links: Dafür hat die App eigene Navigation. */
function ohneNavigation(bloecke) {
  const istNav = (b) =>
    b?.art === 'absatz' && (klartext(b.inhalt).startsWith('Weiter: ') || klartext(b.inhalt).includes(' · weiter: '))
  const hatHandbuchLink = (b) =>
    b?.art === 'absatz' && b.inhalt.some((t) => t.art === 'link' && t.href === '/hilfe') && klartext(b.inhalt).includes('Handbuch')
  const rest = [...bloecke]
  if (istNav(rest[0]) || hatHandbuchLink(rest[0])) rest.shift()
  if (istNav(rest.at(-1))) rest.pop()
  if (rest.at(-1)?.art === 'linie') rest.pop()
  return rest
}

export function handbuchAusMarkdown(markdown) {
  const zeilen = markdown.replace(/\r\n/g, '\n').split('\n')
  const bloecke = []
  let titel = ''
  let i = 0
  const sammle = (passt) => {
    const start = i
    while (i < zeilen.length && passt(zeilen[i], i - start)) i++
    return zeilen.slice(start, i)
  }

  while (i < zeilen.length) {
    const z = zeilen[i]
    let m
    if (!z.trim()) {
      i++
    } else if ((m = /^(#{1,3}) (.+)$/.exec(z))) {
      i++
      const inhalt = inline(m[2])
      if (m[1].length === 1) titel = klartext(inhalt)
      else bloecke.push({ art: 'titel', ebene: m[1].length, id: sprungmarke(klartext(inhalt)), text: klartext(inhalt) })
    } else if (/^---+$/.test(z)) {
      i++
      bloecke.push({ art: 'linie' })
    } else if (/^<br clear="both">$/.test(z)) {
      i++
      bloecke.push({ art: 'umbruch' })
    } else if (z.startsWith('<img ')) {
      i++
      bloecke.push({ art: 'bild', ...bild(z), neben: /align="right"/.test(z) })
    } else if (z.startsWith('<table>')) {
      const html = []
      do html.push(zeilen[i++])
      while (i < zeilen.length && !html.at(-1).includes('</table>'))
      bloecke.push(bilderreihe(html.join('\n')))
    } else if (z.startsWith('|')) {
      const [kopf, , ...reihen] = sammle((l) => l.startsWith('|'))
      bloecke.push({ art: 'tabelle', kopf: zellen(kopf), zeilen: reihen.map(zellen) })
    } else if (z.startsWith('> ')) {
      const text = sammle((l) => l.startsWith('>')).map((l) => l.replace(/^>\s?/, ''))
      bloecke.push({ art: 'hinweis', inhalt: inline(text.join(' ')) })
    } else if ((m = /^(-|\d+\.) /.exec(z))) {
      const geordnet = m[1] !== '-'
      const punkte = []
      for (const l of sammle((l) => /^(-|\d+\.) /.test(l) || /^\s{2,}\S/.test(l))) {
        const punkt = /^(?:-|\d+\.) (.*)$/.exec(l)
        if (punkt) punkte.push(punkt[1])
        else if (/^\s+(-|\d+\.) /.test(l)) throw new Error(`Handbuch: verschachtelte Liste „${l.trim()}“`)
        else punkte[punkte.length - 1] += ` ${l.trim()}`
      }
      bloecke.push({ art: 'liste', geordnet, punkte: punkte.map(inline) })
    } else if (/^(<|#|```|\s)/.test(z)) {
      throw new Error(`Handbuch: nicht unterstütztes Markdown „${z.trim()}“`)
    } else {
      const text = sammle((l, n) => l.trim() && (n === 0 || !/^(#|- |\d+\. |\||>|<(img|table|br)|---)/.test(l)))
      bloecke.push({ art: 'absatz', inhalt: inline(text.map((l) => l.trim()).join(' ')) })
    }
  }
  if (!titel) throw new Error('Handbuch: Überschrift fehlt')
  return { titel, bloecke: ohneNavigation(bloecke) }
}

/** Alle Bildpfade eines Kapitels, ohne Doppelte */
export function bildquellen(bloecke) {
  const alle = bloecke.flatMap((b) => (b.art === 'bild' ? [b.quelle] : b.art === 'bilder' ? b.bilder.map((x) => x.quelle) : []))
  return [...new Set(alle)]
}
