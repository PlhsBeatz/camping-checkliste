'use client'

import { useTranslations } from 'next-intl'
import { usePathname } from 'next/navigation'
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { Check, CloudUpload, Trash2, Undo2 } from 'lucide-react'
import {
  beobachteErfolg,
  entferneRueckgaengig,
  leseErfolg,
  schliesseErfolg,
  type Erfolg,
  type ErfolgsSymbol,
} from '@/lib/meldung'
import { cn } from '@/lib/utils'

const DAUER_MS = 5000
const HINAUS_MS = 200
const WISCH_SCHWELLE = 72
const WISCH_START = 8
/** Abstand zum Fensterrand, wenn unten nichts steht */
const RAND_UNTEN = 24
const ABSTAND = 12

const SYMBOLE: Record<ErfolgsSymbol, typeof Check> = { haken: Check, geloescht: Trash2, wolke: CloudUpload }

/** Steht einmal im Layout; ausgelöst wird sie von überall mit `meldeErfolg`. */
export function ErfolgsMeldung() {
  const erfolg = useSyncExternalStore(beobachteErfolg, leseErfolg, () => null)
  const pathname = usePathname()

  // Rückgängig gehört zur Seite, die es angeboten hat
  const letzterPfad = useRef(pathname)
  useEffect(() => {
    if (letzterPfad.current === pathname) return
    letzterPfad.current = pathname
    entferneRueckgaengig()
  }, [pathname])

  // Der Rahmen steht immer, sonst sagen Screenreader den neuen Inhalt nicht an
  return (
    <div role="status" aria-live="polite" aria-atomic="true">
      {erfolg && <Meldung key={erfolg.id} erfolg={erfolg} />}
    </div>
  )
}

/**
 * Platz über allem, was unten schon steht (`data-unten-belegt`: Plus-Knopf, Offline-Banner,
 * Auswahlleiste, Update-Hinweis). `data-meldung-rechts` gibt am PC die rechte Kante vor.
 */
function messePlatz(el: HTMLElement): { unten: number; rechts: number | null } {
  const { left, right } = el.getBoundingClientRect()
  let unten = RAND_UNTEN
  for (const b of document.querySelectorAll<HTMLElement>('[data-unten-belegt]')) {
    if (b.closest('[aria-hidden="true"]')) continue
    const r = b.getBoundingClientRect()
    if (r.height === 0 || r.top >= window.innerHeight || r.right <= left || r.left >= right) continue
    unten = Math.max(unten, window.innerHeight - r.top + ABSTAND)
  }
  const anker = window.innerWidth >= 1024 ? document.querySelector('[data-meldung-rechts]') : null
  return {
    unten: Math.round(unten),
    rechts: anker ? Math.round(document.documentElement.clientWidth - anker.getBoundingClientRect().right) : null,
  }
}

function usePlatz(ref: React.RefObject<HTMLDivElement | null>) {
  const [platz, setPlatz] = useState<{ unten: number; rechts: number | null }>({ unten: RAND_UNTEN, rechts: null })
  useLayoutEffect(() => {
    const messen = () => {
      if (!ref.current) return
      const neu = messePlatz(ref.current)
      setPlatz((alt) => (alt.unten === neu.unten && alt.rechts === neu.rechts ? alt : neu))
    }
    messen()
    // Banner und Auswahlleiste kommen und gehen, während die Meldung steht
    const takt = setInterval(messen, 200)
    window.addEventListener('resize', messen)
    return () => {
      clearInterval(takt)
      window.removeEventListener('resize', messen)
    }
  }, [ref])
  return platz
}

function Meldung({ erfolg }: { erfolg: Erfolg }) {
  const tc = useTranslations('common')
  const { id, text, detail, symbol, onUndo } = erfolg
  const ref = useRef<HTMLDivElement>(null)
  const { unten, rechts } = usePlatz(ref)
  const [gehtHinaus, setGehtHinaus] = useState(false)
  const [dragX, setDragX] = useState(0)
  const [zieht, setZieht] = useState(false)
  const start = useRef<{ x: number; id: number } | null>(null)

  useEffect(() => {
    const timer = setTimeout(() => setGehtHinaus(true), DAUER_MS)
    return () => clearTimeout(timer)
  }, [])

  // Erst hinausgleiten, dann abmelden
  useEffect(() => {
    if (!gehtHinaus) return
    const timer = setTimeout(() => schliesseErfolg(id), HINAUS_MS)
    return () => clearTimeout(timer)
  }, [gehtHinaus, id])

  const wischenBeginnen = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return
    if ((e.target as HTMLElement).closest('button')) return
    start.current = { x: e.clientX, id: e.pointerId }
    setZieht(true)
    e.currentTarget.setPointerCapture(e.pointerId)
  }
  const wischen = (e: React.PointerEvent<HTMLDivElement>) => {
    if (start.current?.id !== e.pointerId) return
    const dx = e.clientX - start.current.x
    setDragX(Math.abs(dx) < WISCH_START ? 0 : dx)
  }
  const wischenBeenden = (e: React.PointerEvent<HTMLDivElement>) => {
    if (start.current?.id !== e.pointerId) return
    const dx = e.clientX - start.current.x
    start.current = null
    setZieht(false)
    if (Math.abs(dx) < WISCH_SCHWELLE) {
      setDragX(0)
      return
    }
    setDragX(Math.sign(dx) * window.innerWidth)
    setTimeout(() => schliesseErfolg(id), 180)
  }
  /** Die Packliste wertet Wischen als Tabwechsel – die Meldung behält ihre Gesten für sich */
  const nichtWeitergeben = (e: React.TouchEvent) => e.stopPropagation()

  const Symbol = SYMBOLE[symbol]
  return (
    <div
      ref={ref}
      data-erfolgsmeldung
      style={{ bottom: `calc(${unten}px + env(safe-area-inset-bottom) * ${unten === RAND_UNTEN ? 1 : 0})`, right: rechts ?? undefined }}
      className={cn(
        // Über Dialogen (z-50) und dort antippbar: Radix sperrt sonst alles außerhalb
        'pointer-events-auto fixed left-4 right-4 z-[60] transition-[bottom] duration-200 motion-reduce:transition-none',
        'md:left-auto md:right-8 md:w-max md:min-w-[20rem] md:max-w-md lg:right-[max(2rem,calc(100%-1592px))]',
        gehtHinaus
          ? 'pointer-events-none duration-200 fill-mode-forwards motion-safe:animate-out motion-safe:fade-out-0 motion-safe:slide-out-to-bottom-10'
          : 'motion-safe:animate-in motion-safe:slide-in-from-bottom-5'
      )}
      onTouchStart={nichtWeitergeben}
      onTouchMove={nichtWeitergeben}
      onTouchEnd={nichtWeitergeben}
      onTouchCancel={nichtWeitergeben}
    >
      <div
        className="relative flex min-h-14 cursor-grab touch-pan-y items-center gap-3 overflow-hidden rounded-xl bg-brand p-3 text-white shadow-lg active:cursor-grabbing"
        style={{
          transform: dragX ? `translateX(${dragX}px)` : undefined,
          opacity: Math.max(0.35, 1 - Math.abs(dragX) / 280),
          transition: zieht ? 'none' : 'transform 0.18s ease, opacity 0.18s ease',
        }}
        onPointerDown={wischenBeginnen}
        onPointerMove={wischen}
        onPointerUp={wischenBeenden}
        onPointerCancel={wischenBeenden}
      >
        <span
          className={cn(
            'h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white/15',
            // Am Smartphone braucht der Text neben „Rückgängig“ den Platz
            onUndo ? 'hidden sm:inline-flex' : 'inline-flex'
          )}
          aria-hidden
        >
          <Symbol className="h-5 w-5" />
        </span>
        <div className="min-w-0 flex-1 break-words">
          <p className="text-sm font-medium">{text}</p>
          {detail && <p className="text-xs text-white/85">{detail}</p>}
        </div>
        {onUndo && (
          <button
            type="button"
            onClick={() => {
              if (gehtHinaus) return
              onUndo()
              // Hat das Zurücknehmen selbst etwas gemeldet, steht diese Meldung schon da
              schliesseErfolg(id)
            }}
            className="flex min-h-9 shrink-0 items-center gap-1.5 rounded-md bg-accent-orange px-3 text-sm font-semibold text-accent-orange-foreground transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
          >
            <Undo2 className="h-4 w-4" aria-hidden />
            {tc('undo')}
          </button>
        )}
        {onUndo && (
          <span
            aria-hidden
            data-restzeit
            className="absolute inset-x-0 bottom-0 h-1 origin-left bg-white/50 motion-safe:animate-restzeit motion-reduce:hidden"
            style={{ animationDuration: `${DAUER_MS}ms` }}
          />
        )}
      </div>
    </div>
  )
}
