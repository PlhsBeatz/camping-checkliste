import type { StaticImageData } from 'next/image'

/** Daten der Hilfeseite, erzeugt beim Bauen aus `docs/handbuch/*.md` (scripts/hilfe/markdown.mjs) */
export type HilfeText = Array<
  | string
  | { art: 'fett'; inhalt: HilfeText }
  | { art: 'kursiv'; inhalt: HilfeText }
  | { art: 'link'; href: string; inhalt: HilfeText }
>

export type HilfeBild = { quelle: string; alt: string; text?: HilfeText }

export type HilfeBlock =
  | { art: 'titel'; ebene: 2 | 3; id: string; text: string }
  | { art: 'absatz' | 'hinweis'; inhalt: HilfeText }
  | { art: 'liste'; geordnet: boolean; punkte: HilfeText[] }
  | { art: 'tabelle'; kopf: HilfeText[]; zeilen: HilfeText[][] }
  | { art: 'bild'; quelle: string; alt: string; neben: boolean }
  | { art: 'bilder'; bilder: HilfeBild[] }
  | { art: 'linie' | 'umbruch' }

export type HilfeKapitel = {
  titel: string
  bloecke: HilfeBlock[]
  /** Pfad aus dem Markdown → statische Datei mit Größe */
  bilder: Record<string, StaticImageData>
}
