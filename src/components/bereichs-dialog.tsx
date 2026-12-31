'use client'

import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { ChevronLeft, ChevronRight, X, type LucideIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { ResponsiveModal } from '@/components/ui/responsive-modal'
import { cn } from '@/lib/utils'

/** Dezentes Hereingleiten aus der Richtung, in der der neue Inhalt liegt (1 = rechts, -1 = links). */
function gleiteHerein(el: HTMLElement | null, richtung: 1 | -1) {
  if (!el || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
  el.animate(
    [
      { transform: `translateX(${richtung * 28}px)`, opacity: 0.5 },
      { transform: 'none', opacity: 1 },
    ],
    { duration: 200, easing: 'cubic-bezier(0.2, 0, 0, 1)' }
  )
}

interface BereichsDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  /** Titel am Smartphone, solange ein Bereich offen ist (sonst `title`) */
  titelImBereich?: string
  /** Überschrift des Bereichs am PC */
  bereichTitel: string
  /** Offener Bereich; `null` = Übersicht. Am PC steht dann der Standardbereich rechts. */
  aktiv: string | null
  onAktivChange: (aktiv: string | null) => void
  /** Reihenfolge der Bereiche, wenn sich direkt zwischen ihnen wechseln lässt – bestimmt die Bewegungsrichtung */
  reihenfolge?: readonly string[]
  uebersicht: ReactNode
  /** Nur Smartphone: direkter Wechsel zwischen den Bereichen */
  sprungmarken?: ReactNode
  fuss: ReactNode
  /** Nur Smartphone: eigene Fußzeile, solange ein Bereich offen ist */
  fussImBereich?: ReactNode
  /** Neuer Wert = im selben Bereich steht jetzt anderer Inhalt, der oben beginnt */
  ansicht?: string | number
  /** Zurück-Taste in der Übersicht; `true` = der Dialog bleibt offen (z. B. Rückfrage) */
  onZurueckInUebersicht?: () => boolean
  children: ReactNode
}

/**
 * Bearbeiten-Dialog mit Übersicht und Bereichen (#572). Ab `md` stehen Übersicht und Bereich nebeneinander,
 * darunter öffnet die Übersicht einen Bereich; Pfeil und Zurück-Taste führen wieder zu ihr.
 */
export function BereichsDialog({
  open,
  onOpenChange,
  title,
  titelImBereich,
  bereichTitel,
  aktiv,
  onAktivChange,
  reihenfolge,
  uebersicht,
  sprungmarken,
  fuss,
  fussImBereich,
  ansicht,
  onZurueckInUebersicht,
  children,
}: BereichsDialogProps) {
  const t = useTranslations('bereichsDialog')
  const tc = useTranslations('common')
  const titelRef = useRef<HTMLHeadingElement>(null)
  const inhaltRef = useRef<HTMLDivElement>(null)
  const uebersichtRef = useRef<HTMLDivElement>(null)
  const vorherRef = useRef(aktiv)
  const offenRef = useRef(open)
  const browserAnimiertRef = useRef(false)
  const imBereich = aktiv !== null

  // Vor dem Zeichnen, sonst stünde der neue Inhalt kurz still und spränge dann zurück
  useLayoutEffect(() => {
    const warOffen = offenRef.current
    offenRef.current = open
    const vorher = vorherRef.current
    if (vorher === aktiv) return
    vorherRef.current = aktiv
    const browserAnimiert = browserAnimiertRef.current
    browserAnimiertRef.current = false
    inhaltRef.current?.scrollTo({ top: 0 })
    // Am Smartphone verschwindet der angetippte Knopf – der Fokus geht zum neuen Titel
    if (!window.matchMedia('(max-width: 767px)').matches) return
    titelRef.current?.focus({ preventScroll: true })
    // Beim Öffnen bewegt sich schon der ganze Dialog
    if (!open || !warOffen || browserAnimiert) return
    if (aktiv === null) return gleiteHerein(uebersichtRef.current, -1)
    const zurueck =
      vorher !== null && !!reihenfolge && reihenfolge.indexOf(aktiv) < reihenfolge.indexOf(vorher)
    gleiteHerein(inhaltRef.current, zurueck ? -1 : 1)
  }, [aktiv, open, reihenfolge])

  useLayoutEffect(() => {
    inhaltRef.current?.scrollTo({ top: 0 })
  }, [ansicht])

  return (
    <ResponsiveModal
      open={open}
      onOpenChange={onOpenChange}
      title={title}
      customContent
      hideCloseButton
      zurueckMoeglich={imBereich}
      onZurueck={(animiert) => {
        if (!imBereich) return onZurueckInUebersicht?.() ?? false
        browserAnimiertRef.current = !!animiert
        onAktivChange(null)
        return true
      }}
      contentClassName="flex h-[90dvh] flex-col gap-0 overflow-hidden sm:max-w-xl md:h-[min(760px,88dvh)] md:max-w-[980px]"
    >
      <div className="flex shrink-0 items-center gap-1 border-b border-subtle py-2 pl-4 pr-2 md:pl-6 md:pr-4">
        {imBereich && (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="-ml-3 h-11 w-11 shrink-0 md:hidden"
            aria-label={t('zurueck')}
            onClick={() => onAktivChange(null)}
          >
            <ChevronLeft className="h-5 w-5" />
          </Button>
        )}
        <h2
          ref={titelRef}
          tabIndex={-1}
          className="min-w-0 flex-1 text-lg font-bold leading-snug text-brand-heading outline-none"
        >
          <span className={cn('line-clamp-2', imBereich && titelImBereich && 'hidden md:block')}>{title}</span>
          {imBereich && titelImBereich && <span className="line-clamp-2 md:hidden">{titelImBereich}</span>}
        </h2>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="h-11 w-11 shrink-0 text-muted-foreground"
          aria-label={tc('close')}
          onClick={() => onOpenChange(false)}
        >
          <X className="h-5 w-5" />
        </Button>
      </div>

      {imBereich && sprungmarken && <div className="shrink-0 px-3 pt-3 md:hidden">{sprungmarken}</div>}

      <div className="flex min-h-0 flex-1 overflow-x-clip">
        <div
          ref={uebersichtRef}
          className={cn(
            'min-h-0 w-full overflow-y-auto overscroll-y-none px-2 py-3 md:block md:w-[300px] md:shrink-0 md:border-r md:border-subtle md:bg-muted/40 md:px-3 md:py-4',
            imBereich && 'hidden'
          )}
        >
          {uebersicht}
        </div>
        <div
          ref={inhaltRef}
          className={cn(
            'min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-y-none px-4 py-4 md:block md:px-7 md:py-6',
            !imBereich && 'hidden'
          )}
        >
          <h3 className="mb-4 hidden text-lg font-semibold text-brand-heading md:block">{bereichTitel}</h3>
          {children}
        </div>
      </div>

      <div className="shrink-0 border-t border-subtle px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:px-6">
        {imBereich && fussImBereich ? (
          <>
            <div className="md:hidden">{fussImBereich}</div>
            <div className="hidden md:block">{fuss}</div>
          </>
        ) : (
          fuss
        )}
      </div>
    </ResponsiveModal>
  )
}

interface BereichsZeileProps {
  icon?: LucideIcon
  /** Statt des Symbols, z. B. die Nummer einer Station */
  marke?: ReactNode
  titel: string
  wert?: ReactNode
  /** Kleine Marke hinter dem Titel, z. B. Zahl neuer Werte */
  zusatz?: string
  /** Am PC rechts geöffnet */
  gewaehlt: boolean
  onClick: () => void
}

/** Zeile der Übersicht: Bereich mit seinem aktuellen Wert, ein Tipp öffnet ihn. */
export function BereichsZeile({ icon: Icon, marke, titel, wert, zusatz, gewaehlt, onClick }: BereichsZeileProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={gewaehlt ? 'true' : undefined}
      className={cn(
        'flex min-h-14 w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left transition-colors hover:bg-muted',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
        gewaehlt && 'md:bg-primary md:text-white md:hover:bg-primary'
      )}
    >
      {marke ?? (Icon && <Icon className="h-5 w-5 shrink-0" aria-hidden />)}
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold">
          {titel}
          {zusatz && (
            <span className="ml-2 inline-block rounded-full bg-orange-100 px-2 py-px text-xs font-medium text-orange-900">
              {zusatz}
            </span>
          )}
        </span>
        {wert && (
          <span
            className={cn(
              'line-clamp-2 break-words text-sm text-muted-foreground',
              gewaehlt && 'md:text-white/90'
            )}
          >
            {wert}
          </span>
        )}
      </span>
      <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground md:hidden" aria-hidden />
    </button>
  )
}

export type Sprungmarke<T extends string> = { id: T; titel: string; icon: LucideIcon }

/** Direkter Wechsel zwischen den Bereichen am Smartphone, ohne Umweg über die Übersicht. */
export function Sprungmarken<T extends string>({
  bereiche,
  aktiv,
  onWechsel,
}: {
  bereiche: readonly Sprungmarke<T>[]
  aktiv: T | null
  onWechsel: (id: T) => void
}) {
  const t = useTranslations('bereichsDialog')
  return (
    <nav aria-label={t('bereiche')} className="flex gap-0.5 rounded-lg bg-muted p-1">
      {bereiche.map(({ id, titel, icon: Icon }) => (
        <button
          key={id}
          type="button"
          onClick={() => onWechsel(id)}
          aria-current={aktiv === id ? 'true' : undefined}
          className={cn(
            'flex min-h-[52px] min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-md px-1 text-xs font-medium transition-colors',
            'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
            aktiv === id ? 'bg-primary text-white' : 'hover:bg-card'
          )}
        >
          <Icon className="h-[18px] w-[18px]" aria-hidden />
          <span className="max-w-full truncate">{titel}</span>
        </button>
      ))}
    </nav>
  )
}
