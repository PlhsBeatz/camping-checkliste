'use client'

import Image, { type StaticImageData } from 'next/image'
import Link from 'next/link'
import { ExternalLink } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { useState } from 'react'
import { PhotoLightbox } from '@/components/photo-lightbox'
import type { HilfeBlock, HilfeKapitel, HilfeText } from '@/lib/hilfe/typen'
import { cn } from '@/lib/utils'

const LINK_KLASSEN = 'font-medium text-brand-heading underline underline-offset-2 hover:no-underline'

export function Text({ inhalt }: { inhalt: HilfeText }) {
  return inhalt.map((teil, i) => {
    if (typeof teil === 'string') return teil
    const kind = <Text inhalt={teil.inhalt} />
    if (teil.art === 'fett') return <strong key={i} className="font-semibold">{kind}</strong>
    if (teil.art === 'kursiv') return <em key={i}>{kind}</em>
    if (teil.href.startsWith('http')) {
      return (
        <a key={i} href={teil.href} target="_blank" rel="noopener noreferrer" className={LINK_KLASSEN}>
          {kind}
          <ExternalLink className="ml-1 inline h-3.5 w-3.5 align-[-0.125em]" aria-hidden />
        </a>
      )
    }
    return (
      <Link key={i} href={teil.href} prefetch={false} className={LINK_KLASSEN}>
        {kind}
      </Link>
    )
  })
}

/** Screenshot; antippen vergrößert. Ohne Netz und ohne Cache steht dort die Bildbeschreibung. */
function Bild({ bild, alt, onOeffnen }: { bild: StaticImageData; alt: string; onOeffnen: () => void }) {
  const t = useTranslations('hilfe')
  const [fehlt, setFehlt] = useState(false)
  if (fehlt) {
    return (
      <p className="rounded-lg border border-dashed border-subtle bg-muted/40 p-4 text-sm text-muted-foreground">
        {t('bildFehlt', { alt })}
      </p>
    )
  }
  return (
    <button
      type="button"
      onClick={onOeffnen}
      aria-label={t('bildVergroessern', { alt })}
      className="block w-full cursor-zoom-in overflow-hidden rounded-lg border border-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
    >
      <Image src={bild} alt="" onError={() => setFehlt(true)} className="h-auto w-full" />
    </button>
  )
}

const istHochformat = (bild: StaticImageData) => bild.height > bild.width

/** Bausteine eines Kapitels. Überschriften halten Abstand zum Seitenkopf (Sprungziele). */
export function HilfeInhalt({ kapitel, bloecke }: { kapitel: HilfeKapitel; bloecke: HilfeBlock[] }) {
  const [offen, setOffen] = useState<string | null>(null)
  const datei = (quelle: string) => kapitel.bilder[quelle] as StaticImageData

  const block = (b: HilfeBlock, i: number) => {
    switch (b.art) {
      case 'titel': {
        const Titel = b.ebene === 2 ? 'h2' : 'h3'
        return (
          <Titel
            key={i}
            id={b.id}
            className={cn(
              'clear-both scroll-mt-24 font-semibold tracking-tight text-brand-heading',
              b.ebene === 2 ? 'pt-6 text-xl first:pt-0' : 'pt-2 text-lg'
            )}
          >
            {b.text}
          </Titel>
        )
      }
      case 'absatz':
        return <p key={i}><Text inhalt={b.inhalt} /></p>
      case 'hinweis':
        return (
          <blockquote key={i} className="rounded-lg bg-brand-muted px-4 py-3">
            <Text inhalt={b.inhalt} />
          </blockquote>
        )
      case 'liste': {
        const Liste = b.geordnet ? 'ol' : 'ul'
        return (
          // list-inside bräche neben umflossenen Bildern um; overflow-hidden hält die Liste daneben
          <Liste key={i} className={cn('space-y-2 overflow-hidden pl-6', b.geordnet ? 'list-decimal' : 'list-disc')}>
            {b.punkte.map((p, j) => <li key={j}><Text inhalt={p} /></li>)}
          </Liste>
        )
      }
      case 'tabelle':
        return (
          <div key={i} className="overflow-hidden rounded-xl border border-subtle bg-card shadow-sm">
            <table className="w-full text-left text-sm">
              <thead className="bg-muted/60">
                <tr>
                  {b.kopf.map((z, j) => <th key={j} scope="col" className="px-3 py-2 font-semibold sm:px-4"><Text inhalt={z} /></th>)}
                </tr>
              </thead>
              <tbody>
                {b.zeilen.map((zeile, j) => (
                  <tr key={j} className="border-t border-subtle align-top">
                    {zeile.map((z, k) => <td key={k} className="px-3 py-2.5 break-words sm:px-4"><Text inhalt={z} /></td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      case 'bild': {
        const bild = datei(b.quelle)
        return (
          <div
            key={i}
            className={cn(
              istHochformat(bild) && 'mx-auto max-w-[260px]',
              b.neben && 'sm:float-right sm:mb-4 sm:ml-6 sm:mr-0 sm:w-[260px]'
            )}
          >
            <Bild bild={bild} alt={b.alt} onOeffnen={() => setOffen(b.quelle)} />
          </div>
        )
      }
      case 'bilder': {
        // Hochformat nebeneinander; steht ein PC-Bild dabei, am Smartphone untereinander
        const nurHoch = b.bilder.every((x) => istHochformat(datei(x.quelle)))
        return (
          <div key={i} className={cn('flex flex-wrap items-start gap-4', !nurHoch && 'max-sm:flex-col max-sm:items-center')}>
            {b.bilder.map((x) => {
              const bild = datei(x.quelle)
              const hoch = istHochformat(bild)
              return (
                <figure
                  key={x.quelle}
                  // Breite nach Seitenverhältnis: So sind PC- und Smartphone-Bild etwa gleich hoch
                  style={nurHoch ? undefined : { flexGrow: bild.width / bild.height }}
                  className={cn(
                    'min-w-0 space-y-2',
                    nurHoch
                      ? 'w-[calc(50%-0.5rem)] sm:w-0 sm:max-w-[260px] sm:flex-1'
                      : cn('w-full sm:w-0', hoch && 'max-w-[260px]')
                  )}
                >
                  <Bild bild={bild} alt={x.alt} onOeffnen={() => setOffen(x.quelle)} />
                  {x.text ? <figcaption className="text-sm text-muted-foreground"><Text inhalt={x.text} /></figcaption> : null}
                </figure>
              )
            })}
          </div>
        )
      }
      case 'linie':
        return <hr key={i} className="border-subtle" />
      case 'umbruch':
        return <div key={i} className="clear-both !mt-0" />
    }
  }

  return (
    <div className="flow-root max-w-3xl space-y-4 text-base leading-relaxed">
      {bloecke.map(block)}
      <PhotoLightbox
        fotos={Object.keys(kapitel.bilder).map((id) => ({ id }))}
        openId={offen}
        onOpenIdChange={setOffen}
        imageSrc={(id) => datei(id).src}
      />
    </div>
  )
}
