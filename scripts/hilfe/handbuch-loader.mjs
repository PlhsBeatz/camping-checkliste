import { bildquellen, handbuchAusMarkdown } from './markdown.mjs'

/**
 * Loader für `docs/handbuch/*.md` (Webpack und Turbopack, siehe next.config.mjs).
 * Bilder werden als Import übernommen: Der Build liefert sie als statische Dateien mit
 * Prüfsumme im Namen aus und kennt ihre Größe (kein Layout-Sprung beim Laden).
 */
export default function handbuchLoader(markdown) {
  const kapitel = handbuchAusMarkdown(markdown)
  const quellen = bildquellen(kapitel.bloecke)
  return [
    ...quellen.map((q, i) => `import bild${i} from ${JSON.stringify(q)}`),
    `const bilder = { ${quellen.map((q, i) => `${JSON.stringify(q)}: bild${i}`).join(', ')} }`,
    `export default { ...${JSON.stringify(kapitel)}, bilder }`,
  ].join('\n')
}
