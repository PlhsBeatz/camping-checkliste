'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { useEffect, useRef, useState, type MouseEvent } from 'react'
import { BackLink } from '@/components/back-link'
import { HilfeInhalt, Text } from '@/components/hilfe/hilfe-inhalt'
import { ListTile } from '@/components/list-tile'
import { PageHeader } from '@/components/page-header'
import { PageShell } from '@/components/page-shell'
import { useAdaptiveStickyTop } from '@/hooks/use-adaptive-sticky-top'
import { HANDBUCH, HANDBUCH_UEBERSICHT } from '@/lib/hilfe/handbuch'
import type { HilfeBlock, HilfeKapitel } from '@/lib/hilfe/typen'
import { HILFE_KAPITEL, istHilfeKapitel } from '@/lib/hilfe/ziele'
import { cn } from '@/lib/utils'

type Abschnitt = Extract<HilfeBlock, { art: 'titel' }>

/** „1. Packen“ → „Packen“ */
const ohneNummer = (titel: string) => titel.replace(/^\d+\.\s*/, '')

function springeZu(hash: string) {
  const ziel = hash ? document.getElementById(decodeURIComponent(hash.slice(1))) : null
  if (ziel) ziel.scrollIntoView({ behavior: 'instant' })
  else window.scrollTo({ top: 0, behavior: 'instant' })
}

/**
 * Handbuch in der App. Alle Kapitel stecken in dieser einen Seite; Links dazwischen ändern nur die
 * Adresse (`pushState`) – kein Aufruf im Worker, und nach dem ersten Öffnen geht es ohne Netz.
 */
export function HilfeSeite() {
  const t = useTranslations('hilfe')
  const pathname = usePathname()
  const name = pathname.split('/')[2]
  const index = istHilfeKapitel(name) ? HILFE_KAPITEL.indexOf(name) : -1
  const kapitel = istHilfeKapitel(name) ? HANDBUCH[name] : null
  const sprung = useRef<string | null>(null)

  useEffect(() => {
    if (sprung.current === null) return
    springeZu(sprung.current)
    sprung.current = null
  }, [pathname])

  const onLink = (e: MouseEvent) => {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
    const a = e.target instanceof Element ? e.target.closest('a') : null
    if (!a || a.target || a.origin !== location.origin || !/^\/hilfe(\/|$)/.test(a.pathname)) return
    // Vor dem Klick-Handler von next/link: der lässt abgefangene Klicks in Ruhe
    e.preventDefault()
    if (a.href !== location.href) window.history.pushState(null, '', a.href)
    // Nächster Frame: Das Verzeichnis am Smartphone klappt vorher zu
    if (a.pathname === pathname) requestAnimationFrame(() => springeZu(a.hash))
    else sprung.current = a.hash
  }

  return (
    <div onClickCapture={onLink}>
      <PageShell rahmen containerClassName="space-y-6">
        <PageHeader
          title={kapitel ? ohneNummer(kapitel.titel) : t('titel')}
          subtitle={kapitel ? t('kapitelVon', { nummer: index + 1, anzahl: HILFE_KAPITEL.length }) : undefined}
          leading={kapitel ? <BackLink href="/hilfe" variant="icon" label={t('zurUebersicht')} className="-mx-1.5" /> : undefined}
        />
        {kapitel ? <KapitelAnsicht key={name} kapitel={kapitel} index={index} /> : <Uebersicht />}
      </PageShell>
    </div>
  )
}

function Uebersicht() {
  const t = useTranslations('hilfe')
  // Die Kapiteltabelle am Anfang wird zu Kacheln, alles Weitere bleibt wie im Handbuch
  const tabelle = HANDBUCH_UEBERSICHT.bloecke.findIndex((b) => b.art === 'tabelle')
  const kapitel = HANDBUCH_UEBERSICHT.bloecke[tabelle]
  return (
    <>
      {/* <div> um den Text: PageShell gibt direkten Kindern die volle Breite */}
      <div>
        <HilfeInhalt kapitel={HANDBUCH_UEBERSICHT} bloecke={HANDBUCH_UEBERSICHT.bloecke.slice(0, tabelle)} />
      </div>
      <nav aria-label={t('kapitel')}>
        <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {HILFE_KAPITEL.map((name, i) => {
            const text = kapitel?.art === 'tabelle' ? kapitel.zeilen[i]?.[1] : undefined
            return (
              <li key={name}>
                <ListTile asChild className="flex h-full items-center gap-3 transition-colors hover:bg-muted">
                  <Link href={`/hilfe/${name}`} prefetch={false}>
                    <span className="min-w-0 flex-1">
                      <span className="block font-semibold text-brand-heading">{HANDBUCH[name].titel}</span>
                      <span className="mt-0.5 block text-sm text-muted-foreground">{text ? <Text inhalt={text} /> : null}</span>
                    </span>
                    <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                  </Link>
                </ListTile>
              </li>
            )
          })}
        </ul>
      </nav>
      <div>
        <HilfeInhalt kapitel={HANDBUCH_UEBERSICHT} bloecke={HANDBUCH_UEBERSICHT.bloecke.slice(tabelle + 1)} />
      </div>
    </>
  )
}

function KapitelAnsicht({ kapitel, index }: { kapitel: HilfeKapitel; index: number }) {
  const t = useTranslations('hilfe')
  const abschnitte = kapitel.bloecke.filter((b): b is Abschnitt => b.art === 'titel')
  const [spalte, setSpalte] = useState<HTMLElement | null>(null)
  const top = useAdaptiveStickyTop(spalte, 96)
  const [verzeichnisOffen, setVerzeichnisOffen] = useState(false)

  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
      {/* Smartphone und Tablet: zugeklappt über dem Text */}
      <details
        open={verzeichnisOffen}
        onToggle={(e) => setVerzeichnisOffen(e.currentTarget.open)}
        className="group rounded-xl border border-subtle bg-card shadow-sm xl:hidden"
      >
        <summary className="flex cursor-pointer list-none items-center justify-between px-4 py-3 font-medium [&::-webkit-details-marker]:hidden">
          {t('inDiesemKapitel')}
          <ChevronDown className="h-4 w-4 text-muted-foreground transition-transform group-open:rotate-180" aria-hidden />
        </summary>
        <Verzeichnis abschnitte={abschnitte} onAuswahl={() => setVerzeichnisOffen(false)} />
      </details>

      <div className="min-w-0 space-y-8">
        <HilfeInhalt kapitel={kapitel} bloecke={kapitel.bloecke} />
        <nav aria-label={t('kapitelWechseln')} className="grid max-w-3xl gap-3 sm:grid-cols-2">
          <KapitelLink index={index - 1} richtung="zurueck" />
          <KapitelLink index={index + 1} richtung="weiter" />
        </nav>
      </div>

      <aside className="hidden xl:block">
        <div ref={setSpalte} style={{ top }} className="sticky rounded-xl border border-subtle bg-card shadow-sm">
          <p className="px-4 pb-1 pt-3 font-medium">{t('inDiesemKapitel')}</p>
          <Verzeichnis abschnitte={abschnitte} />
        </div>
      </aside>
    </div>
  )
}

function Verzeichnis({ abschnitte, onAuswahl }: { abschnitte: Abschnitt[]; onAuswahl?: () => void }) {
  const t = useTranslations('hilfe')
  const pathname = usePathname()
  return (
    <nav aria-label={t('inDiesemKapitel')} className="px-2 pb-2">
      <ul>
        {abschnitte.map((a) => (
          <li key={a.id}>
            <Link
              href={`${pathname}#${a.id}`}
              prefetch={false}
              onClickCapture={onAuswahl}
              className={cn('block rounded-md py-2 pr-2 text-sm hover:bg-muted', a.ebene === 2 ? 'pl-2' : 'pl-6 text-muted-foreground')}
            >
              {a.text}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  )
}

function KapitelLink({ index, richtung }: { index: number; richtung: 'zurueck' | 'weiter' }) {
  const t = useTranslations('hilfe')
  const name = HILFE_KAPITEL[index]
  if (!name) return null
  const weiter = richtung === 'weiter'
  return (
    <ListTile asChild className={cn('flex items-center gap-3 transition-colors hover:bg-muted', weiter && 'sm:col-start-2')}>
      <Link href={`/hilfe/${name}`} prefetch={false}>
        {weiter ? null : <ChevronLeft className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />}
        <span className={cn('min-w-0 flex-1', weiter && 'sm:text-right')}>
          <span className="block text-xs text-muted-foreground">{t(richtung)}</span>
          <span className="block font-medium text-brand-heading">{HANDBUCH[name].titel}</span>
        </span>
        {weiter ? <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden /> : null}
      </Link>
    </ListTile>
  )
}
