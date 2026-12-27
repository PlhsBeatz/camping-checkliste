import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { bildquellen, handbuchAusMarkdown, inline, linkziel, sprungmarke } from '../../../../scripts/hilfe/markdown.mjs'
import type { HilfeBlock } from '../typen'
import { HILFE_KAPITEL, HILFE_ZIELE } from '../ziele'

const ORDNER = resolve(__dirname, '../../../../docs/handbuch')
const lies = (datei: string) => {
  const { titel, bloecke } = handbuchAusMarkdown(readFileSync(join(ORDNER, datei), 'utf8'))
  return { titel, bloecke: bloecke as HilfeBlock[] }
}
const seiten = new Map([
  ['/hilfe', lies('README.md')],
  ...HILFE_KAPITEL.map((name) => [`/hilfe/${name}`, lies(`${name}.md`)] as const),
])

function links(wert: unknown): string[] {
  if (Array.isArray(wert)) return wert.flatMap(links)
  if (!wert || typeof wert !== 'object') return []
  const eigene = 'href' in wert && typeof wert.href === 'string' ? [wert.href] : []
  return [...eigene, ...Object.values(wert).flatMap(links)]
}

function zielFehlt(seite: string, href: string): boolean {
  const [pfad, anker] = href.split('#')
  const ziel = seiten.get(pfad || seite)
  return !ziel || (!!anker && !ziel.bloecke.some((b) => b.art === 'titel' && b.id === anker))
}

describe('Handbuch in der App', () => {
  it('kennt jedes Kapitel aus docs/handbuch', () => {
    const dateien = readdirSync(ORDNER).filter((d) => d.endsWith('.md') && d !== 'README.md')
    expect(dateien.map((d) => d.replace('.md', '')).sort()).toEqual([...HILFE_KAPITEL].sort())
  })

  it('hat keine toten internen Links', () => {
    const tot = [...seiten].flatMap(([seite, s]) =>
      links(s.bloecke)
        .filter((href) => !href.startsWith('http') && zielFehlt(seite, href))
        .map((href) => `${seite} → ${href}`)
    )
    expect(tot).toEqual([])
  })

  it('verlinkt nur vorhandene Dateien im Repo', () => {
    const praefix = linkziel('../../')
    const fehlt = [...seiten.values()]
      .flatMap((s) => links(s.bloecke))
      .filter((href) => href.startsWith(praefix) && !existsSync(resolve(ORDNER, '../..', href.slice(praefix.length))))
    expect(fehlt).toEqual([])
  })

  it('findet alle Bilder', () => {
    const quellen = [...seiten.values()].flatMap((s) => bildquellen(s.bloecke))
    expect(quellen.length).toBeGreaterThan(20)
    expect(quellen.filter((q) => !existsSync(resolve(ORDNER, q)))).toEqual([])
  })

  it.each(Object.entries(HILFE_ZIELE))('Hilfe-Knopf „%s“ führt zu einem Abschnitt', (_thema, href) => {
    expect(zielFehlt('/hilfe', href)).toBe(false)
  })

  it('lässt Kopf- und Fußnavigation weg, die Übersicht beginnt mit der Kapiteltabelle', () => {
    for (const [seite, s] of seiten) {
      const text = JSON.stringify(s.bloecke)
      expect(text, seite).not.toMatch(/weiter: |Weiter: /)
      expect(s.bloecke.at(-1)?.art, seite).not.toBe('linie')
    }
    const tabelle = seiten.get('/hilfe')?.bloecke.find((b) => b.art === 'tabelle')
    expect(tabelle?.art === 'tabelle' && tabelle.zeilen.map((z) => links(z)[0])).toEqual(
      HILFE_KAPITEL.map((name) => `/hilfe/${name}`)
    )
  })
})

describe('Markdown-Umwandlung', () => {
  it('bildet Sprungmarken wie GitHub', () => {
    expect(sprungmarke('Zuladung: Pack-Status')).toBe('zuladung-pack-status')
    expect(sprungmarke('Entweder – oder')).toBe('entweder--oder')
    expect(sprungmarke('Rastplätze merken')).toBe('rastplätze-merken')
  })

  it('übersetzt Links', () => {
    expect(linkziel('packen.md#auf-papier')).toBe('/hilfe/packen#auf-papier')
    expect(linkziel('README.md')).toBe('/hilfe')
    expect(linkziel('#module')).toBe('#module')
    expect(linkziel('../HOME_ASSISTANT.md')).toMatch(/\/blob\/main\/docs\/HOME_ASSISTANT\.md$/)
  })

  it('erkennt Links mit Klammern in der Adresse', () => {
    expect(inline('[Foto](https://example.org/See_(Germany)_01.jpg) und')).toEqual([
      { art: 'link', href: 'https://example.org/See_(Germany)_01.jpg', inhalt: ['Foto'] },
      ' und',
    ])
  })

  it('meldet nicht unterstütztes Markdown', () => {
    for (const md of ['```\ncode\n```', '#### Tief', 'Text mit `Code`', '<video src="x">', '- a\n  - b'])
      expect(() => handbuchAusMarkdown(`# Titel\n\n${md}\n`), md).toThrow(/Handbuch/)
  })
})
